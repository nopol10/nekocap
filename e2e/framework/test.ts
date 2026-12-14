/**
 * The `test` every spec imports. It is Playwright's test with:
 *
 *  - `step(title, body)`: a named step. Shows up in the HTML report like
 *    test.step, and in recording mode also as a caption in the video.
 *  - `openSecondBrowser()`: a separate, signed-out browser for tests that
 *    need two people at once. It gets the same network rules and recording.
 *  - recording mode (`recordActions`): animates every interaction — a virtual
 *    cursor glides to the target, clicks ripple, typing and key presses are
 *    shown — and keeps the step caption on screen across navigations.
 *    With it off, nothing is injected into the page at all.
 *  - a hermetic network: requests to anything other than the local stack are
 *    blocked, so third-party widgets and embeds can't make tests flaky.
 *  - fresh pages: the website's 60-second page cache is bypassed with Next.js'
 *    own revalidation header (see fresh-pages.ts).
 */
import fs from "node:fs";
import path from "node:path";
import {
  test as base,
  expect,
  type BrowserContext,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { alwaysRenderFresh } from "./fresh-pages";
import { instrumentLocators } from "./instrument-locators";
import {
  ActionRecorder,
  PACES,
  recordContext,
  recorderFor,
  type StepInfo,
} from "./recorder";

export type StepFn = {
  <T>(title: string, body: () => Promise<T>): Promise<T>;
};

export type TestOptions = {
  /** Draw the step caption, cursor and action effects. Use with video recording. */
  recordActions: boolean;
  /** fast | normal | slow — how long the animations take in recording mode. */
  actionPace: string;
  /** Let pages reach hosts outside the local stack (off by default). */
  allowExternalNetwork: boolean;
  /** Where to copy each test's finished video, named after the test. Empty = don't copy. */
  videoOutputDir: string;
};

type Fixtures = {
  step: StepFn;
  /** Opens a page in a new, separate browser context (another person). */
  openSecondBrowser: () => Promise<Page>;
};

type Internal = {
  _currentStep: { value: StepInfo | null };
};

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

async function prepareContext(
  context: BrowserContext,
  options: {
    allowExternalNetwork: boolean;
    recordActions: boolean;
    actionPace: string;
  },
  currentStep: () => StepInfo | null,
) {
  if (!options.allowExternalNetwork) {
    await context.route(
      (url) =>
        url.protocol !== "data:" &&
        url.protocol !== "blob:" &&
        !LOCAL_HOSTS.has(url.hostname),
      (route) => route.abort("blockedbyclient"),
    );
  }
  await alwaysRenderFresh(context);
  if (options.recordActions) {
    await recordContext(
      context,
      PACES[options.actionPace] ?? PACES.normal,
      currentStep,
    );
  }
}

async function saveVideos(
  context: BrowserContext,
  dir: string,
  baseName: string,
) {
  const pages = context.pages();
  const videos = pages
    .map((p) => p.video())
    .filter((v): v is NonNullable<typeof v> => !!v);
  // Videos are only written once their page closes.
  await Promise.all(pages.map((p) => p.close().catch(() => undefined)));
  if (!dir || !videos.length) return;
  fs.mkdirSync(dir, { recursive: true });
  await Promise.all(
    videos.map((video, i) =>
      video
        .saveAs(path.join(dir, `${baseName}${i ? `-tab-${i + 1}` : ""}.webm`))
        .catch(() => undefined),
    ),
  );
}

function videoBaseName(testInfo: TestInfo) {
  return slug(`${path.basename(testInfo.file, ".spec.ts")}-${testInfo.title}`);
}

export const test = base.extend<TestOptions & Fixtures & Internal>({
  recordActions: [false, { option: true }],
  actionPace: ["normal", { option: true }],
  allowExternalNetwork: [false, { option: true }],
  videoOutputDir: ["", { option: true }],

  _currentStep: async ({}, use, testInfo) => {
    // Until the first step, the video shows a title card naming the test.
    await use({
      value: { test: testInfo.title, title: testInfo.title, number: "▶" },
    });
  },

  context: async (
    {
      context,
      recordActions,
      actionPace,
      allowExternalNetwork,
      videoOutputDir,
      _currentStep,
    },
    use,
    testInfo,
  ) => {
    await prepareContext(
      context,
      { allowExternalNetwork, recordActions, actionPace },
      () => _currentStep.value,
    );
    await use(context);
    if (videoOutputDir)
      await saveVideos(context, videoOutputDir, videoBaseName(testInfo));
  },

  page: async ({ page, recordActions, actionPace, _currentStep }, use) => {
    if (recordActions) {
      // Make sure the overlay is registered before the test's first navigation.
      await ActionRecorder.attach(
        page,
        PACES[actionPace] ?? PACES.normal,
        _currentStep.value,
      );
      instrumentLocators(page);
    }
    await use(page);
  },

  openSecondBrowser: async (
    {
      browser,
      contextOptions,
      baseURL,
      viewport,
      locale,
      timezoneId,
      video,
      recordActions,
      actionPace,
      allowExternalNetwork,
      videoOutputDir,
      _currentStep,
    },
    use,
    testInfo,
  ) => {
    const contexts: BrowserContext[] = [];
    const videoMode = typeof video === "string" ? video : video?.mode;
    const recordVideo = !!videoMode && videoMode !== "off";
    await use(async () => {
      const context = await browser.newContext({
        ...contextOptions,
        baseURL,
        viewport,
        locale,
        timezoneId,
        recordVideo: recordVideo
          ? {
              dir: testInfo.outputPath(`second-browser-${contexts.length + 1}`),
              size: viewport ?? undefined,
            }
          : undefined,
      });
      contexts.push(context);
      await prepareContext(
        context,
        { allowExternalNetwork, recordActions, actionPace },
        () => _currentStep.value,
      );
      const page = await context.newPage();
      if (recordActions) {
        await ActionRecorder.attach(
          page,
          PACES[actionPace] ?? PACES.normal,
          _currentStep.value,
        );
        instrumentLocators(page);
      }
      return page;
    });
    for (const [i, context] of contexts.entries()) {
      await saveVideos(
        context,
        videoOutputDir,
        `${videoBaseName(testInfo)}-browser-${i + 2}`,
      );
      await context.close().catch(() => undefined);
    }
  },

  step: async ({ context, recordActions, _currentStep }, use, testInfo) => {
    const counters: number[] = [0];
    const titles: string[] = [];

    const step: StepFn = async (title, body) => {
      counters[counters.length - 1] += 1;
      const number = counters.join(".");
      return test.step(`${number}. ${title}`, async () => {
        if (recordActions) {
          const info: StepInfo = {
            test: testInfo.title,
            title,
            number,
            crumbs: [...titles],
          };
          _currentStep.value = info;
          // Show it in every open window, the second browser's included.
          const pages = [...context.pages(), ...otherPages(context)];
          await Promise.all(pages.map((p) => recorderFor(p)?.showStep(info)));
        }
        counters.push(0);
        titles.push(title);
        try {
          return await body();
        } finally {
          counters.pop();
          titles.pop();
        }
      });
    };
    await use(step);
  },
});

/** Pages of the other contexts in this worker's browser (the second browser). */
function otherPages(context: BrowserContext): Page[] {
  const browser = context.browser();
  if (!browser) return [];
  return browser
    .contexts()
    .filter((c) => c !== context)
    .flatMap((c) => c.pages());
}

function slug(text: string) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 120);
}

export { expect };
