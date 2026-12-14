import type { BrowserContext, Locator, Page } from "@playwright/test";
import {
  installOverlayRuntime,
  OVERLAY_KEY,
  type OverlayApi,
} from "./overlay-runtime";

/**
 * How long things take on screen in recording mode. Only used when recording;
 * with recording off none of this code runs.
 */
export type Pace = {
  /** Upper bound for a cursor glide. Short hops are quicker. */
  move: number;
  /** Pause after the cursor lands, before the real action fires. */
  beforeAction: number;
  /** Pause after an action so the viewer sees what it did. */
  afterAction: number;
  /** Pause when a new step caption appears. */
  stepIntro: number;
  /** How long bubbles, key badges and highlights stay up. */
  annotation: number;
};

export const PACES: Record<string, Pace> = {
  fast: {
    move: 350,
    beforeAction: 80,
    afterAction: 150,
    stepIntro: 400,
    annotation: 900,
  },
  normal: {
    move: 650,
    beforeAction: 160,
    afterAction: 300,
    stepIntro: 900,
    annotation: 1400,
  },
  slow: {
    move: 1000,
    beforeAction: 300,
    afterAction: 600,
    stepIntro: 1600,
    annotation: 2200,
  },
};

type Rect = { x: number; y: number; width: number; height: number };
type StepInfo = {
  test?: string;
  title: string;
  number?: string;
  crumbs?: string[];
};

const recorders = new WeakMap<Page, ActionRecorder>();

/** Overlay calls that show something happening on a page. */
const ACTIVITY = new Set<keyof OverlayApi>([
  "moveCursor",
  "press",
  "highlight",
  "bubble",
  "keys",
  "toast",
  "trail",
  "scroll",
]);

const browserLabels = new WeakMap<BrowserContext, string>();

/**
 * Name whose browser a context is ("Admin's browser"). In recording mode the
 * name shows in the corner of each of its pages, so a video that switches
 * between browsers says whose screen you're looking at.
 */
export async function labelBrowser(
  context: BrowserContext,
  label: string,
): Promise<void> {
  browserLabels.set(context, label);
  await Promise.all(
    context.pages().map((page) => recorderFor(page)?.setBadge(label)),
  );
}

export function browserLabel(context: BrowserContext): string | undefined {
  return browserLabels.get(context);
}

let activityListener: ((page: Page) => void) | null = null;

/**
 * Be told each time a page shows an action or a check. Used to cut the
 * videos of several browsers into one video that follows the action.
 * Pass null to stop. A worker runs one test at a time, so one listener is enough.
 */
export function onPageActivity(listener: ((page: Page) => void) | null) {
  activityListener = listener;
}

export function recorderFor(page: Page): ActionRecorder | undefined {
  return recorders.get(page);
}

/**
 * Node-side half of the overlay: one per page. It remembers the current step
 * and cursor position so they come back after every navigation, and turns
 * Playwright actions into on-screen animations.
 */
export class ActionRecorder {
  private step: StepInfo | null = null;
  /** True while a locator action is animating/running (see instrument-locators). */
  busy = false;
  /** Settles once the overlay script is registered on the page. */
  ready: Promise<void> = Promise.resolve();
  private cursor = { x: -100, y: -100 };

  constructor(
    readonly page: Page,
    readonly pace: Pace,
  ) {}

  static async attach(
    page: Page,
    pace: Pace,
    initialStep?: StepInfo | null,
  ): Promise<ActionRecorder> {
    const existing = recorders.get(page);
    if (existing) {
      await existing.ready;
      return existing;
    }
    const recorder = new ActionRecorder(page, pace);
    recorders.set(page, recorder);
    recorder.step = initialStep ?? null;
    recorder.ready = (async () => {
      await page.addInitScript(installOverlayRuntime);
      // Bring the caption and cursor back on every new document.
      page.on("domcontentloaded", () => void recorder.restore());
      recorder.wrapPageMethods();
      // The page may already have a document (e.g. a popup).
      await recorder.inject();
    })();
    await recorder.ready;
    return recorder;
  }

  /** For documents that existed before addInitScript was registered. */
  private async inject() {
    try {
      await this.page.evaluate(installOverlayRuntime);
      await this.restore();
    } catch {
      // Page closed or navigating; the init script will handle the next one.
    }
  }

  private async call<K extends keyof OverlayApi>(
    method: K,
    ...args: unknown[]
  ): Promise<unknown> {
    if (this.page.isClosed()) return undefined;
    if (ACTIVITY.has(method)) activityListener?.(this.page);
    try {
      return await this.page.evaluate(
        ([key, name, params]) => {
          const api = (
            window as unknown as Record<
              string,
              Record<string, (...a: unknown[]) => unknown>
            >
          )[key as string];
          if (!api) return undefined;
          return api[name as string](...(params as unknown[]));
        },
        [OVERLAY_KEY, method, args] as const,
      );
    } catch {
      // Visuals must never fail a test (navigation, closed page, etc.).
      return undefined;
    }
  }

  async restore() {
    await this.call("ensure");
    if (this.step) await this.call("setStep", this.step, false);
    const badge = browserLabels.get(this.page.context());
    if (badge) await this.call("setBadge", badge);
    if (this.cursor.x >= 0)
      await this.call("moveCursor", this.cursor.x, this.cursor.y, 0);
  }

  wait(ms: number) {
    return new Promise((r) => setTimeout(r, ms));
  }

  // ---------------------------------------------------------------- steps
  async showStep(info: StepInfo) {
    this.step = info;
    await this.call("setStep", info, true);
    await this.wait(this.pace.stepIntro);
  }

  async setBadge(text: string | null) {
    await this.call("setBadge", text);
  }

  // ---------------------------------------------------------------- pointer
  async moveTo(x: number, y: number) {
    this.cursor = { x, y };
    await this.call("moveCursor", x, y, this.pace.move);
  }

  async clickAt(
    x: number,
    y: number,
    options: { button?: string; clickCount?: number } = {},
  ) {
    await this.moveTo(x, y);
    await this.wait(this.pace.beforeAction);
    await this.call("press", x, y, options);
  }

  async highlight(rect: Rect, kind: "action" | "check" = "action") {
    await this.call("highlight", rect, this.pace.annotation, kind);
  }

  async bubble(
    rect: Rect | null,
    label: string,
    text: string,
    typewriter = false,
    kind: "action" | "check" = "action",
  ) {
    await this.call(
      "bubble",
      rect,
      label,
      text,
      this.pace.annotation + (typewriter ? 900 : 0),
      {
        typewriter,
        kind,
      },
    );
  }

  async keys(keys: string[]) {
    await this.call("keys", keys, this.pace.annotation);
  }

  async toast(label: string, text: string) {
    await this.call("toast", label, text, this.pace.annotation + 400);
  }

  async trail(from: { x: number; y: number }, to: { x: number; y: number }) {
    await this.call("trail", from, to, this.pace.annotation);
  }

  async scroll(direction: "up" | "down") {
    await this.call("scroll", direction, this.pace.annotation);
  }

  async mouseDown() {
    await this.call("mouseDown");
  }

  async mouseUp() {
    await this.call("mouseUp");
  }

  async settle() {
    await this.wait(this.pace.afterAction);
  }

  // ------------------------------------------------- page-level interactions
  private wrapPageMethods() {
    const page = this.page;
    const recorder = this;

    const wrapNavigation = (
      name: "goto" | "reload" | "goBack" | "goForward",
      label: string,
    ) => {
      const original = (
        page[name] as (...a: unknown[]) => Promise<unknown>
      ).bind(page);
      (page as unknown as Record<string, unknown>)[name] = async (
        ...args: unknown[]
      ) => {
        const result = await original(...args);
        const path =
          name === "goto"
            ? describeUrl(String(args[0]), page.url())
            : describeUrl(page.url(), page.url());
        await recorder.toast(label, path);
        await recorder.settle();
        return result;
      };
    };
    wrapNavigation("goto", "Open");
    wrapNavigation("reload", "Reload");
    wrapNavigation("goBack", "Back");
    wrapNavigation("goForward", "Forward");

    const mouse = page.mouse;
    const m = {
      click: mouse.click.bind(mouse),
      dblclick: mouse.dblclick.bind(mouse),
      move: mouse.move.bind(mouse),
      down: mouse.down.bind(mouse),
      up: mouse.up.bind(mouse),
      wheel: mouse.wheel.bind(mouse),
    };
    mouse.click = async (x, y, options) => {
      await recorder.clickAt(x, y, {
        button: options?.button,
        clickCount: options?.clickCount,
      });
      await m.click(x, y, options);
      await recorder.settle();
    };
    mouse.dblclick = async (x, y, options) => {
      await recorder.clickAt(x, y, { button: options?.button, clickCount: 2 });
      await m.dblclick(x, y, options);
      await recorder.settle();
    };
    mouse.move = async (x, y, options) => {
      await recorder.moveTo(x, y);
      await m.move(x, y, options);
    };
    mouse.down = async (options) => {
      await recorder.mouseDown();
      await m.down(options);
    };
    mouse.up = async (options) => {
      await m.up(options);
      await recorder.mouseUp();
    };
    mouse.wheel = async (dx, dy) => {
      await recorder.scroll(dy < 0 ? "up" : "down");
      await m.wheel(dx, dy);
      await recorder.settle();
    };

    const keyboard = page.keyboard;
    const k = {
      press: keyboard.press.bind(keyboard),
      type: keyboard.type.bind(keyboard),
      insertText: keyboard.insertText.bind(keyboard),
    };
    keyboard.press = async (key, options) => {
      await recorder.keys(splitChord(key));
      await recorder.wait(recorder.pace.beforeAction);
      await k.press(key, options);
      await recorder.settle();
    };
    keyboard.type = async (text, options) => {
      await recorder.bubble(null, "Type", text, true);
      await k.type(text, options);
      await recorder.settle();
    };
    keyboard.insertText = async (text) => {
      await recorder.bubble(null, "Insert text", text);
      await k.insertText(text);
      await recorder.settle();
    };
  }
}

function describeUrl(target: string, current: string): string {
  try {
    const url = new URL(target, current || undefined);
    return `${url.pathname}${url.search}`;
  } catch {
    return target;
  }
}

export function splitChord(key: string): string[] {
  const names: Record<string, string> = {
    Control: "Ctrl",
    ControlOrMeta: process.platform === "darwin" ? "⌘" : "Ctrl",
    Meta: "⌘",
    ArrowUp: "↑",
    ArrowDown: "↓",
    ArrowLeft: "←",
    ArrowRight: "→",
    " ": "Space",
  };
  return key.split("+").map((part) => names[part] ?? part);
}

/** Attach recorders to the given page and every page the context opens later (popups). */
export async function recordContext(
  context: BrowserContext,
  pace: Pace,
  currentStep: () => StepInfo | null,
): Promise<void> {
  context.on("page", (page) => {
    void ActionRecorder.attach(page, pace, currentStep());
  });
  for (const page of context.pages()) {
    await ActionRecorder.attach(page, pace, currentStep());
  }
}

export type { Locator, Rect, StepInfo };

/**
 * Show a short note in the video, e.g. for something the browser does that a
 * video can't show (a native dialog). Does nothing when recording is off.
 */
export async function note(
  page: Page,
  label: string,
  text: string,
): Promise<void> {
  const recorder = recorderFor(page);
  if (!recorder) return;
  await recorder.toast(label, text);
  await recorder.wait(recorder.pace.afterAction);
}
