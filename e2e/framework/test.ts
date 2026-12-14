/**
 * The `test` every spec imports. It is Playwright's test with:
 *
 *  - `step(title, body)`: a named step. Shows up in the HTML report like
 *    test.step, and in recording mode also as a caption in the video.
 *  - `openSecondBrowser({ label, firstLabel })`: a separate, signed-out
 *    browser for tests that need two people at once. It gets the same network
 *    rules and recording, and the labels name whose browser is whose.
 *  - one video per test: when a test uses several browsers or tabs, their
 *    videos are cut together so the video follows whichever page is acting
 *    (see video-timeline.ts).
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
  browserLabel,
  labelBrowser,
  onPageActivity,
  PACES,
  recordContext,
  recorderFor,
  type StepInfo,
} from "./recorder";
import { VideoTimeline } from "./video-timeline";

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

export type SecondBrowserOptions = {
  /** Shown in the corner of this browser's pages in the video, e.g. "Volunteer's browser". */
  label?: string;
  /** The same for the test's first browser, e.g. "Admin's browser". */
  firstLabel?: string;
};

type Fixtures = {
  step: StepFn;
  /** Opens a page in a new, separate browser context (another person). */
  openSecondBrowser: (options?: SecondBrowserOptions) => Promise<Page>;
};

type Internal = {
  _currentStep: { value: StepInfo | null };
  _video: { timeline: VideoTimeline; partFile: () => string } | null;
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

async function keepVideos(
  context: BrowserContext,
  video: NonNullable<Internal["_video"]>,
) {
  // Videos are only written once their page closes.
  await Promise.all(
    context
      .pages()
      .map((page) => video.timeline.closeAndKeep(page, video.partFile())),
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

  _video: async ({ videoOutputDir, video }, use, testInfo) => {
    const mode = typeof video === "string" ? video : video?.mode;
    if (!videoOutputDir || !mode || mode === "off") {
      await use(null);
      return;
    }
    const timeline = new VideoTimeline();
    let parts = 0;
    onPageActivity((page) => timeline.activity(page));
    await use({
      timeline,
      partFile: () => testInfo.outputPath(`video-part-${++parts}.webm`),
    });
    onPageActivity(null);
    // Runs after every browser of the test has closed its pages.
    await timeline.save(videoOutputDir, videoBaseName(testInfo));
  },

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
      _currentStep,
      _video,
    },
    use,
  ) => {
    if (_video) {
      for (const page of context.pages()) _video.timeline.addPage(page);
      context.on("page", (page) => _video.timeline.addPage(page));
    }
    await prepareContext(
      context,
      { allowExternalNetwork, recordActions, actionPace },
      () => _currentStep.value,
    );
    await use(context);
    if (_video) await keepVideos(context, _video);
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
      context: firstContext,
      _currentStep,
      _video,
    },
    use,
    testInfo,
  ) => {
    const contexts: BrowserContext[] = [];
    const videoMode = typeof video === "string" ? video : video?.mode;
    const recordVideo = !!videoMode && videoMode !== "off";
    await use(async (options = {}) => {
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
      if (_video) context.on("page", (page) => _video.timeline.addPage(page));
      if (recordActions) {
        await labelBrowser(
          firstContext,
          options.firstLabel ?? browserLabel(firstContext) ?? "Browser 1",
        );
        await labelBrowser(
          context,
          options.label ?? `Browser ${contexts.length + 1}`,
        );
      }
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
    for (const context of contexts) {
      if (_video) await keepVideos(context, _video);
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
