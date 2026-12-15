import type { Locator, Page } from "@playwright/test";
import { recorderFor, splitChord, type ActionRecorder } from "./recorder";

/**
 * Teaches Playwright's Locator to animate itself before acting, but only on
 * pages that have an ActionRecorder (recording mode). Tests keep using the
 * normal Playwright API — `getByRole(...).click()` — and get a visible cursor,
 * click ripple, typing bubble and so on in the video for free.
 *
 * This is installed once per worker and only when recording is on, so with
 * recording off Playwright runs completely untouched.
 */

type AnyFn = (...args: unknown[]) => Promise<unknown>;
type Rect = { x: number; y: number; width: number; height: number };

let installed = false;

export function instrumentLocators(page: Page) {
  if (installed) return;
  installed = true;
  const proto = Object.getPrototypeOf(page.locator("html")) as Record<
    string,
    AnyFn
  >;
  const original: Record<string, AnyFn> = {};
  for (const name of [
    "click",
    "dblclick",
    "tap",
    "hover",
    "fill",
    "clear",
    "type",
    "pressSequentially",
    "press",
    "check",
    "uncheck",
    "setChecked",
    "selectOption",
    "setInputFiles",
    "dragTo",
    "focus",
    "selectText",
    "scrollIntoViewIfNeeded",
    "boundingBox",
    "_expect",
  ]) {
    if (typeof proto[name] === "function") original[name] = proto[name];
  }

  /** Measure the element without going through our own wrappers. */
  async function locate(
    recorder: ActionRecorder,
    locator: Locator,
    timeout?: number,
  ): Promise<Rect | null> {
    const t = Math.min(timeout ?? 10_000, 10_000);
    try {
      await original.scrollIntoViewIfNeeded.call(locator, { timeout: t });
    } catch {
      // Not visible / strict-mode violation: let the real action report it.
      return null;
    }
    try {
      return (await original.boundingBox.call(locator, {
        timeout: t,
      })) as Rect | null;
    } catch {
      return null;
    }
  }

  function center(rect: Rect, position?: { x: number; y: number }) {
    if (position) return { x: rect.x + position.x, y: rect.y + position.y };
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  }

  function wrap(
    name: string,
    visual: (
      recorder: ActionRecorder,
      locator: Locator,
      args: unknown[],
    ) => Promise<void>,
    after?: (
      recorder: ActionRecorder,
      locator: Locator,
      args: unknown[],
    ) => Promise<void>,
  ) {
    const fn = original[name];
    if (!fn) return;
    proto[name] = async function (this: Locator, ...args: unknown[]) {
      const recorder = recorderFor(this.page());
      // Some actions call others internally (clear -> fill); animate once.
      if (!recorder || recorder.busy) return fn.apply(this, args);
      recorder.busy = true;
      try {
        await visual(recorder, this, args);
        const result = await fn.apply(this, args);
        if (after) await after(recorder, this, args);
        else await recorder.settle();
        return result;
      } finally {
        recorder.busy = false;
      }
    };
  }

  const opts = (args: unknown[], index: number) =>
    (args[index] ?? {}) as Record<string, unknown>;

  // ---- pointer actions ----------------------------------------------------
  const pointer =
    (clickCount: (o: Record<string, unknown>) => number, optionIndex = 0) =>
    async (recorder: ActionRecorder, locator: Locator, args: unknown[]) => {
      const o = opts(args, optionIndex);
      if (o.trial) return;
      const rect = await locate(
        recorder,
        locator,
        o.timeout as number | undefined,
      );
      if (!rect) return;
      const point = center(
        rect,
        o.position as { x: number; y: number } | undefined,
      );
      await recorder.highlight(rect);
      await recorder.clickAt(point.x, point.y, {
        button: o.button as string | undefined,
        clickCount: clickCount(o),
      });
    };

  wrap(
    "click",
    pointer((o) => (o.clickCount as number) || 1),
  );
  wrap(
    "dblclick",
    pointer(() => 2),
  );
  wrap(
    "tap",
    pointer(() => 1),
  );
  wrap("hover", async (recorder, locator, args) => {
    const o = opts(args, 0);
    const rect = await locate(
      recorder,
      locator,
      o.timeout as number | undefined,
    );
    if (!rect) return;
    const point = center(
      rect,
      o.position as { x: number; y: number } | undefined,
    );
    await recorder.highlight(rect);
    await recorder.moveTo(point.x, point.y);
    await recorder.wait(recorder.pace.beforeAction);
  });

  // ---- text input ---------------------------------------------------------
  const typing =
    (label: string, textIndex: number | null, typewriter: boolean) =>
    async (recorder: ActionRecorder, locator: Locator, args: unknown[]) => {
      const rect = await locate(recorder, locator);
      if (rect) {
        const p = center(rect);
        await recorder.highlight(rect);
        await recorder.clickAt(Math.min(rect.x + 24, p.x), p.y);
      }
      const text = textIndex === null ? "" : String(args[textIndex] ?? "");
      await recorder.bubble(
        rect,
        label,
        text || "(empty)",
        typewriter && !!text,
      );
    };
  wrap("fill", typing("Type", 0, true));
  wrap("type", typing("Type", 0, true));
  wrap("pressSequentially", typing("Type", 0, true));
  wrap("clear", typing("Clear field", null, false));

  wrap("press", async (recorder, locator, args) => {
    const rect = await locate(recorder, locator);
    if (rect) await recorder.highlight(rect);
    await recorder.keys(splitChord(String(args[0])));
    await recorder.wait(recorder.pace.beforeAction);
  });

  // ---- toggles and selects ------------------------------------------------
  const toggle =
    (label: (args: unknown[]) => string) =>
    async (recorder: ActionRecorder, locator: Locator, args: unknown[]) => {
      const rect = await locate(recorder, locator);
      if (!rect) return;
      const p = center(rect);
      await recorder.highlight(rect);
      await recorder.clickAt(p.x, p.y);
      await recorder.bubble(rect, label(args), "");
    };
  wrap(
    "check",
    toggle(() => "☑ Check"),
  );
  wrap(
    "uncheck",
    toggle(() => "☐ Uncheck"),
  );
  wrap(
    "setChecked",
    toggle((args) => (args[0] ? "☑ Check" : "☐ Uncheck")),
  );

  wrap("selectOption", async (recorder, locator, args) => {
    const rect = await locate(recorder, locator);
    if (rect) {
      const p = center(rect);
      await recorder.highlight(rect);
      await recorder.clickAt(p.x, p.y);
    }
    await recorder.bubble(rect, "Select", describeSelection(args[0]));
  });

  wrap("setInputFiles", async (recorder, locator, args) => {
    // File inputs are often hidden; fall back to a bubble at the top.
    let rect: Rect | null = null;
    try {
      rect = (await original.boundingBox.call(locator, {
        timeout: 2000,
      })) as Rect | null;
    } catch {
      rect = null;
    }
    if (rect && rect.width > 2 && rect.height > 2) {
      const p = center(rect);
      await recorder.highlight(rect);
      await recorder.clickAt(p.x, p.y);
    }
    await recorder.bubble(rect, "📄 Upload", describeFiles(args[0]));
    await recorder.wait(recorder.pace.beforeAction);
  });

  // ---- drag and drop ------------------------------------------------------
  wrap("dragTo", async (recorder, locator, args) => {
    const target = args[0] as Locator;
    const from = await locate(recorder, locator);
    const to = await locate(recorder, target);
    if (!from || !to) return;
    const a = center(from);
    const b = center(to);
    await recorder.highlight(from);
    await recorder.moveTo(a.x, a.y);
    await recorder.mouseDown();
    await recorder.trail(a, b);
    await recorder.highlight(to);
    await recorder.moveTo(b.x, b.y);
    await recorder.mouseUp();
  });

  // ---- focus, select, scroll ---------------------------------------------
  wrap("focus", async (recorder, locator) => {
    const rect = await locate(recorder, locator);
    if (rect) await recorder.highlight(rect);
  });
  wrap("selectText", async (recorder, locator) => {
    const rect = await locate(recorder, locator);
    if (rect) {
      await recorder.highlight(rect);
      await recorder.bubble(rect, "Select text", "");
    }
  });
  wrap("scrollIntoViewIfNeeded", async (recorder, locator) => {
    const before = await recorder.page
      .evaluate(() => window.scrollY)
      .catch(() => 0);
    const box = (await original.boundingBox
      .call(locator)
      .catch(() => null)) as Rect | null;
    if (box)
      await recorder.scroll(box.y < 0 ? "up" : before >= 0 ? "down" : "up");
  });

  // ---- assertions (best effort) -------------------------------------------
  // `expect(locator).toBeVisible()` and friends go through Locator._expect.
  // This is a private Playwright method, so the hook is optional: if a future
  // Playwright renames it, assertions simply won't be highlighted.
  if (original._expect) {
    const fn = original._expect;
    proto._expect = async function (this: Locator, ...args: unknown[]) {
      const result = (await fn.apply(this, args)) as
        | { matches?: boolean }
        | undefined;
      const recorder = recorderFor(this.page());
      const options = (args[1] ?? {}) as { isNot?: boolean };
      if (recorder && result && result.matches === !options.isNot) {
        await showAssertion(
          recorder,
          this,
          String(args[0] ?? ""),
          !!options.isNot,
          original,
        );
      }
      return result;
    };
  }
}

async function showAssertion(
  recorder: ActionRecorder,
  locator: Locator,
  expression: string,
  isNot: boolean,
  original: Record<string, AnyFn>,
) {
  const label = describeExpectation(expression, isNot);
  let rect: Rect | null = null;
  if (!(isNot && /visible|attached/.test(expression))) {
    try {
      rect = (await original.boundingBox.call(locator, {
        timeout: 1000,
      })) as Rect | null;
    } catch {
      rect = null;
    }
  }
  if (rect && rect.width > 0 && rect.height > 0) {
    await recorder.highlight(rect, "check");
  }
  await recorder.bubble(rect, "✔ Check", label, false, "check");
  await recorder.wait(Math.round(recorder.pace.afterAction * 1.5));
}

function describeExpectation(expression: string, isNot: boolean): string {
  const map: Record<string, string> = {
    "to.be.visible": "is visible",
    "to.be.hidden": "is hidden",
    "to.be.attached": "is on the page",
    "to.be.detached": "is gone",
    "to.be.enabled": "is enabled",
    "to.be.disabled": "is disabled",
    "to.be.checked": "is checked",
    "to.be.unchecked": "is unchecked",
    "to.be.editable": "is editable",
    "to.be.focused": "has focus",
    "to.be.empty": "is empty",
    "to.have.text": "has the expected text",
    "to.contain.text": "contains the expected text",
    "to.have.value": "has the expected value",
    "to.have.count": "has the expected count",
    "to.have.attribute": "has the expected attribute",
    "to.have.url": "is at the expected address",
    "to.have.title": "has the expected title",
  };
  const text = map[expression] ?? expression.replace(/\./g, " ");
  return isNot ? `not: ${text}` : text;
}

function describeSelection(value: unknown): string {
  const one = (v: unknown): string => {
    if (typeof v === "string") return v;
    if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      return String(o.label ?? o.value ?? o.index ?? "");
    }
    return String(v);
  };
  return Array.isArray(value) ? value.map(one).join(", ") : one(value);
}

function describeFiles(value: unknown): string {
  const one = (v: unknown): string => {
    if (typeof v === "string") return v.split(/[\\/]/).pop() || v;
    if (v && typeof v === "object" && "name" in (v as object))
      return String((v as { name: string }).name);
    return "file";
  };
  if (Array.isArray(value))
    return value.length ? value.map(one).join(", ") : "(no files)";
  return one(value);
}
