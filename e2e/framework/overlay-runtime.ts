/**
 * Runs inside the page under test (injected with page.addInitScript), but only
 * when recording mode is on. It draws the step caption, the virtual cursor
 * and the action effects into a closed shadow root that:
 *
 *  - sits on <html>, outside the React tree, so it never touches the app's DOM
 *    or causes hydration mismatches;
 *  - is position: fixed, pointer-events: none and on the top z-index, so it
 *    can't take clicks or change layout;
 *  - is aria-hidden and in a *closed* shadow root, so getByRole / getByText /
 *    getByLabel never see its text and can't be confused by it.
 *
 * Everything here must be self-contained: Playwright serialises this function
 * and runs it in the browser, so it can't import anything.
 */
export function installOverlayRuntime(): void {
  const KEY = "__nekocapE2EOverlay";
  const w = window as unknown as Record<string, unknown>;
  if (w[KEY]) return;

  // Popups and iframes get the script too; only draw in the top window.
  let isTop = true;
  try {
    isTop = window.top === window;
  } catch {
    isTop = false;
  }
  if (!isTop) return;

  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; }
    .layer { position: fixed; inset: 0; pointer-events: none; overflow: hidden;
      font-family: "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }

    /* ---- whose browser this is (tests with several browsers) ---- */
    .badge { position: absolute; right: 16px; bottom: 16px; display: none;
      padding: 7px 14px; border-radius: 999px; background: rgba(17,20,31,.88);
      color: #fff; font-size: 15px; font-weight: 600;
      box-shadow: 0 4px 14px rgba(0,0,0,.3); border: 2px solid #ff7a59; }
    .badge.visible { display: block; }

    /* ---- step caption ---- */
    .step { position: absolute; left: 16px; bottom: 16px; max-width: min(560px, 70vw);
      background: rgba(17, 20, 31, 0.88); color: #fff; border-radius: 12px;
      padding: 10px 14px 12px; box-shadow: 0 8px 24px rgba(0,0,0,.35);
      border-left: 5px solid #ff7a59; opacity: 0; transform: translateY(8px);
      transition: opacity .25s ease, transform .25s ease; }
    .step.visible { opacity: 1; transform: translateY(0); }
    .step .test { font-size: 11px; letter-spacing: .04em; text-transform: uppercase;
      color: #ffb59f; margin-bottom: 4px; white-space: nowrap; overflow: hidden;
      text-overflow: ellipsis; }
    .step .crumbs { font-size: 12px; color: #b9c0d4; margin-bottom: 2px; }
    .step .title { font-size: 18px; font-weight: 600; line-height: 1.3; }
    .step .num { display: inline-block; min-width: 26px; height: 22px; padding: 0 6px;
      margin-right: 8px; border-radius: 11px; background: #ff7a59; color: #11141f;
      font-size: 13px; font-weight: 700; text-align: center; line-height: 22px;
      vertical-align: 2px; }
    .step.flash { animation: stepflash .6s ease; }
    @keyframes stepflash { 0% { box-shadow: 0 0 0 0 rgba(255,122,89,.9); }
      100% { box-shadow: 0 0 0 14px rgba(255,122,89,0); } }

    /* ---- cursor ---- */
    .cursor { position: absolute; left: 0; top: 0; width: 28px; height: 28px;
      transform: translate(-100px, -100px); will-change: transform;
      filter: drop-shadow(0 2px 3px rgba(0,0,0,.45)); }
    .cursor svg { width: 28px; height: 28px; transform-origin: 3px 3px;
      transition: transform .12s ease; }
    .cursor.down svg { transform: scale(.82); }

    /* ---- click ripple ---- */
    .ripple { position: absolute; width: 16px; height: 16px; margin: -8px 0 0 -8px;
      border-radius: 50%; border: 3px solid #ff7a59; background: rgba(255,122,89,.35);
      animation: ripple .6s ease-out forwards; }
    .ripple.right { border-color: #4f8cff; background: rgba(79,140,255,.35); }
    @keyframes ripple { from { transform: scale(.6); opacity: 1; }
      to { transform: scale(4.2); opacity: 0; } }

    /* ---- target highlight ---- */
    .highlight { position: absolute; border: 2px solid #ff7a59; border-radius: 6px;
      background: rgba(255,122,89,.10); box-shadow: 0 0 0 4px rgba(255,122,89,.18);
      transition: opacity .3s ease; }
    .highlight.check { border-color: #2fbf71; background: rgba(47,191,113,.10);
      box-shadow: 0 0 0 4px rgba(47,191,113,.2); }
    .highlight.fade { opacity: 0; }

    /* ---- bubbles next to targets (typing, select, upload, check) ---- */
    .bubble { position: absolute; max-width: 420px; padding: 6px 10px; border-radius: 8px;
      background: #11141f; color: #fff; font-size: 14px; line-height: 1.35;
      box-shadow: 0 6px 18px rgba(0,0,0,.35); white-space: pre-wrap; word-break: break-word;
      opacity: 0; transform: translateY(4px); transition: opacity .2s, transform .2s; }
    .bubble.visible { opacity: 1; transform: translateY(0); }
    .bubble .label { color: #ffb59f; font-weight: 600; margin-right: 6px; }
    .bubble.check .label { color: #7ee2a8; }
    .caret { display: inline-block; width: 2px; height: 1em; background: #ff7a59;
      vertical-align: -2px; margin-left: 1px; animation: blink .8s steps(1) infinite; }
    @keyframes blink { 50% { opacity: 0; } }

    /* ---- keyboard ---- */
    .keys { position: absolute; left: 50%; bottom: 22px; transform: translateX(-50%);
      display: flex; gap: 6px; }
    .key { min-width: 40px; padding: 8px 12px; border-radius: 8px; background: #f4f5f8;
      color: #11141f; font: 600 16px/1 ui-monospace, Menlo, Consolas, monospace;
      text-align: center; border-bottom: 4px solid #b9c0d4;
      box-shadow: 0 6px 18px rgba(0,0,0,.35); animation: keyin .18s ease; }
    @keyframes keyin { from { transform: translateY(10px); opacity: 0; } }

    /* ---- toast (navigation, reload, scroll…) ---- */
    .toast { position: absolute; top: 14px; left: 50%; transform: translateX(-50%);
      padding: 8px 14px; border-radius: 20px; background: rgba(17,20,31,.88); color: #fff;
      font-size: 14px; box-shadow: 0 6px 18px rgba(0,0,0,.35); max-width: 80vw;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      animation: toastin .2s ease; }
    .toast b { color: #ffb59f; font-weight: 600; margin-right: 6px; }
    @keyframes toastin { from { opacity: 0; transform: translate(-50%, -8px); } }

    /* ---- drag trail ---- */
    .trail { position: absolute; height: 3px; background: repeating-linear-gradient(90deg,
      #ff7a59 0 8px, transparent 8px 14px); transform-origin: 0 50%; opacity: .9; }
    .scroll { position: absolute; right: 18px; top: 50%; width: 34px; height: 34px;
      margin-top: -17px; border-radius: 50%; background: rgba(17,20,31,.85); color: #fff;
      font-size: 20px; line-height: 34px; text-align: center; }
  `;

  const CURSOR_SVG =
    '<svg viewBox="0 0 28 28" xmlns="http://www.w3.org/2000/svg">' +
    '<path d="M3 2 L3 23 L8.6 17.6 L12.4 26 L16 24.4 L12.3 16.2 L20 16.2 Z" ' +
    'fill="#ffffff" stroke="#11141f" stroke-width="1.8" stroke-linejoin="round"/></svg>';

  let host: HTMLElement | null = null;
  let layer: HTMLElement | null = null;
  let cursorEl: HTMLElement | null = null;
  let stepEl: HTMLElement | null = null;
  let keysEl: HTMLElement | null = null;
  let badgeEl: HTMLElement | null = null;
  let badgeText: string | null = null;
  const cursor = { x: -100, y: -100 };
  let currentStep: StepInfo | null = null;

  type StepInfo = {
    test?: string;
    title: string;
    number?: string;
    crumbs?: string[];
  };

  function el(tag: string, cls?: string, html?: string): HTMLElement {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (html !== undefined) node.innerHTML = html;
    return node;
  }

  function escapeHtml(text: string): string {
    return text.replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c] as string,
    );
  }

  function ensure(): boolean {
    if (host && host.isConnected) return true;
    const root = document.documentElement;
    if (!root) return false;
    host = document.createElement("nekocap-e2e-overlay");
    host.setAttribute("aria-hidden", "true");
    host.setAttribute("data-e2e-overlay", "");
    // Inline styles on the host so page CSS can't reposition it.
    host.style.cssText =
      "all: initial !important; position: fixed !important; inset: 0 !important;" +
      "pointer-events: none !important; z-index: 2147483647 !important;" +
      "display: block !important; contain: strict !important;";
    const shadow = host.attachShadow({ mode: "closed" });
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(CSS);
      shadow.adoptedStyleSheets = [sheet];
    } catch {
      shadow.appendChild(el("style", undefined, CSS));
    }
    layer = el("div", "layer");
    stepEl = el("div", "step");
    keysEl = el("div", "keys");
    cursorEl = el("div", "cursor", CURSOR_SVG);
    badgeEl = el("div", "badge");
    layer.append(stepEl, keysEl, badgeEl, cursorEl);
    shadow.appendChild(layer);
    root.appendChild(host);
    placeCursor(cursor.x, cursor.y, 0);
    if (currentStep) renderStep(currentStep, false);
    renderBadge();
    return true;
  }

  // Keep the overlay attached if the page rewrites <html>'s children.
  const observer = new MutationObserver(() => {
    if (host && !host.isConnected) {
      host = null;
      ensure();
    }
  });
  const startObserving = () => {
    if (document.documentElement) {
      observer.observe(document.documentElement, { childList: true });
    }
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      ensure();
      startObserving();
    });
  } else {
    ensure();
    startObserving();
  }

  function sleep(ms: number) {
    return new Promise((r) => setTimeout(r, ms));
  }

  function placeCursor(x: number, y: number, durationMs: number) {
    cursor.x = x;
    cursor.y = y;
    if (!cursorEl) return;
    cursorEl.style.transition = durationMs
      ? `transform ${durationMs}ms cubic-bezier(.45,.05,.25,1)`
      : "none";
    cursorEl.style.transform = `translate(${x - 3}px, ${y - 3}px)`;
  }

  function renderBadge() {
    if (!badgeEl) return;
    badgeEl.textContent = badgeText ?? "";
    badgeEl.classList.toggle("visible", !!badgeText);
  }

  function renderStep(info: StepInfo, flash: boolean) {
    currentStep = info;
    if (!ensure() || !stepEl) return;
    const crumbs =
      info.crumbs && info.crumbs.length
        ? `<div class="crumbs">${info.crumbs.map(escapeHtml).join(" › ")}</div>`
        : "";
    stepEl.innerHTML =
      (info.test ? `<div class="test">${escapeHtml(info.test)}</div>` : "") +
      crumbs +
      `<div class="title">${
        info.number ? `<span class="num">${escapeHtml(info.number)}</span>` : ""
      }${escapeHtml(info.title)}</div>`;
    stepEl.classList.add("visible");
    if (flash) {
      stepEl.classList.remove("flash");
      void stepEl.offsetWidth;
      stepEl.classList.add("flash");
    }
  }

  function addTransient(node: HTMLElement, lifetimeMs: number) {
    if (!ensure() || !layer) return;
    // Keep transient effects under the cursor.
    layer.insertBefore(node, cursorEl);
    setTimeout(() => node.remove(), lifetimeMs);
  }

  type Rect = { x: number; y: number; width: number; height: number };

  function placeNear(node: HTMLElement, rect: Rect | null) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (!rect) {
      node.style.left = `${Math.max(16, vw / 2 - 160)}px`;
      node.style.top = "60px";
      return;
    }
    const below = rect.y + rect.height + 10;
    const top = below + 40 < vh ? below : Math.max(10, rect.y - 46);
    node.style.left = `${Math.min(
      Math.max(10, rect.x),
      Math.max(10, vw - 430),
    )}px`;
    node.style.top = `${top}px`;
  }

  const api = {
    ensure,
    setStep(info: StepInfo, flash = true) {
      renderStep(info, flash);
    },
    clearStep() {
      currentStep = null;
      stepEl?.classList.remove("visible");
    },
    /** A label naming whose browser this is, or null to hide it. */
    setBadge(text: string | null) {
      badgeText = text;
      if (ensure()) renderBadge();
    },
    getBadge() {
      return badgeText;
    },
    getCursor() {
      return { x: cursor.x, y: cursor.y };
    },
    /** For the framework's own self-test: what the caption currently says. */
    getStep() {
      return currentStep
        ? { number: currentStep.number ?? "", title: currentStep.title }
        : null;
    },
    /** Glide the cursor to a point; resolves when it gets there. */
    async moveCursor(x: number, y: number, durationMs: number) {
      if (!ensure()) return;
      const distance = Math.hypot(x - cursor.x, y - cursor.y);
      // Short hops are quicker so the video doesn't drag.
      const duration =
        cursor.x < 0
          ? Math.min(durationMs, 350)
          : Math.round(Math.min(durationMs, 180 + distance * 0.9));
      if (cursor.x < 0) {
        // First appearance: start from the middle of the screen.
        placeCursor(window.innerWidth / 2, window.innerHeight / 2, 0);
        void cursorEl?.offsetWidth;
      }
      placeCursor(x, y, duration);
      await sleep(duration + 30);
    },
    async press(
      x: number,
      y: number,
      options: { button?: string; clickCount?: number } = {},
    ) {
      if (!ensure()) return;
      const count = Math.max(1, options.clickCount || 1);
      for (let i = 0; i < count; i++) {
        cursorEl?.classList.add("down");
        const ripple = el(
          "div",
          `ripple${options.button === "right" ? " right" : ""}`,
        );
        ripple.style.left = `${x}px`;
        ripple.style.top = `${y}px`;
        addTransient(ripple, 700);
        await sleep(110);
        cursorEl?.classList.remove("down");
        if (i < count - 1) await sleep(90);
      }
    },
    mouseDown() {
      cursorEl?.classList.add("down");
    },
    mouseUp() {
      cursorEl?.classList.remove("down");
    },
    highlight(
      rect: Rect,
      lifetimeMs: number,
      kind: "action" | "check" = "action",
    ) {
      const box = el("div", `highlight${kind === "check" ? " check" : ""}`);
      box.style.left = `${rect.x - 4}px`;
      box.style.top = `${rect.y - 4}px`;
      box.style.width = `${rect.width + 8}px`;
      box.style.height = `${rect.height + 8}px`;
      addTransient(box, lifetimeMs);
      setTimeout(
        () => box.classList.add("fade"),
        Math.max(0, lifetimeMs - 300),
      );
    },
    /** A labelled bubble next to an element, e.g. "Type: hello". */
    async bubble(
      rect: Rect | null,
      label: string,
      text: string,
      lifetimeMs: number,
      options: { typewriter?: boolean; kind?: "action" | "check" } = {},
    ) {
      const node = el(
        "div",
        `bubble${options.kind === "check" ? " check" : ""}`,
      );
      const labelEl = el("span", "label");
      labelEl.textContent = label;
      const textEl = el("span");
      node.append(labelEl, textEl);
      placeNear(node, rect);
      addTransient(node, lifetimeMs);
      void node.offsetWidth;
      node.classList.add("visible");
      if (options.typewriter && text) {
        const caret = el("span", "caret");
        node.append(caret);
        const perChar = Math.max(12, Math.min(55, 900 / text.length));
        for (let i = 1; i <= text.length; i++) {
          textEl.textContent = text.slice(0, i);
          await sleep(perChar);
        }
        caret.remove();
      } else {
        textEl.textContent = text;
      }
    },
    keys(keys: string[], lifetimeMs: number) {
      if (!ensure() || !keysEl) return;
      keysEl.innerHTML = "";
      for (const key of keys) {
        const k = el("div", "key");
        k.textContent = key;
        keysEl.appendChild(k);
      }
      const snapshot = keysEl.innerHTML;
      setTimeout(() => {
        if (keysEl && keysEl.innerHTML === snapshot) keysEl.innerHTML = "";
      }, lifetimeMs);
    },
    toast(label: string, text: string, lifetimeMs: number) {
      const node = el("div", "toast");
      const b = el("b");
      b.textContent = label;
      node.append(b, document.createTextNode(text));
      addTransient(node, lifetimeMs);
    },
    trail(
      from: { x: number; y: number },
      to: { x: number; y: number },
      lifetimeMs: number,
    ) {
      const line = el("div", "trail");
      const length = Math.hypot(to.x - from.x, to.y - from.y);
      const angle = (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;
      line.style.left = `${from.x}px`;
      line.style.top = `${from.y}px`;
      line.style.width = `${length}px`;
      line.style.transform = `rotate(${angle}deg)`;
      addTransient(line, lifetimeMs);
    },
    scroll(direction: "up" | "down", lifetimeMs: number) {
      const node = el("div", "scroll");
      node.textContent = direction === "up" ? "↑" : "↓";
      addTransient(node, lifetimeMs);
    },
  };

  Object.defineProperty(window, KEY, { value: api, enumerable: false });
}

export type OverlayApi = {
  ensure(): boolean;
  setStep(
    info: { test?: string; title: string; number?: string; crumbs?: string[] },
    flash?: boolean,
  ): void;
  clearStep(): void;
  setBadge(text: string | null): void;
  getBadge(): string | null;
  getCursor(): { x: number; y: number };
  getStep(): { number: string; title: string } | null;
  moveCursor(x: number, y: number, durationMs: number): Promise<void>;
  press(
    x: number,
    y: number,
    options?: { button?: string; clickCount?: number },
  ): Promise<void>;
  mouseDown(): void;
  mouseUp(): void;
  highlight(
    rect: { x: number; y: number; width: number; height: number },
    lifetimeMs: number,
    kind?: "action" | "check",
  ): void;
  bubble(
    rect: { x: number; y: number; width: number; height: number } | null,
    label: string,
    text: string,
    lifetimeMs: number,
    options?: { typewriter?: boolean; kind?: "action" | "check" },
  ): Promise<void>;
  keys(keys: string[], lifetimeMs: number): void;
  toast(label: string, text: string, lifetimeMs: number): void;
  trail(
    from: { x: number; y: number },
    to: { x: number; y: number },
    lifetimeMs: number,
  ): void;
  scroll(direction: "up" | "down", lifetimeMs: number): void;
};

export const OVERLAY_KEY = "__nekocapE2EOverlay";
