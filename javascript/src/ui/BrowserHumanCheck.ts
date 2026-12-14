// The uploader's human check in a browser: when the uploader's site asks visitors for one, CalmLens's
// check runs in a CDN frame, hidden unless the visitor needs to click. The frame shows just below
// the uploader it's for (or at the bottom of the window without one), above the page, and follows
// the uploader as the page scrolls. It stays in one place in the document, a child of `<body>`,
// because moving a frame reloads it, which would start the check again. `UploadController` uses it
// by default wherever there is a page; React Native apps pass their own `humanCheck`.

import type { CalmLensAppClientOptions } from "../client/CalmLensTypes";
import type { HumanCheckAction } from "../contract/HumanCheck";
import { humanCheckAppearance } from "../contract/HumanCheck";
import { renderHumanCheck } from "./comments/HumanCheck";
import { DEFAULT_MESSAGES } from "./Messages";
import { pageColorScheme } from "./SiteTheme";

type HumanCheckRunner = NonNullable<CalmLensAppClientOptions["humanCheck"]>;

/** The frame's size once it's shown: Turnstile's widget. */
const FRAME_WIDTH = 300;
const FRAME_HEIGHT = 65;
/** The gap between the uploader and the frame below it. */
const GAP = 8;

/** Whether this runs in a page, where the CDN frame can show. */
export const canShowHumanCheck = () =>
  typeof document !== "undefined" && typeof window !== "undefined" && Boolean(document.body);

/**
 * Where the shown frame goes: just below `anchor`, lined up with its start, or above it when there
 * is no room below in the window. Without an anchor in the page, at the bottom of the window.
 */
export const humanCheckPosition = (
  anchor: { top: number; bottom: number; left: number; right: number } | undefined,
  window: { width: number; height: number },
): { top: number; left: number } => {
  const width = Math.min(FRAME_WIDTH, window.width);
  if (!anchor)
    return {
      top: window.height - FRAME_HEIGHT - 16,
      left: Math.max(0, (window.width - width) / 2),
    };
  const below = anchor.bottom + GAP;
  const top =
    below + FRAME_HEIGHT <= window.height || anchor.top - GAP - FRAME_HEIGHT < 0
      ? below
      : anchor.top - GAP - FRAME_HEIGHT;
  const left = Math.min(Math.max(0, anchor.left), Math.max(0, window.width - width));
  return { top, left };
};

/**
 * Floats a human check's `frame` above the page in a holder added to `<body>`: just below
 * `anchor` (or over it, with `over`), and at the bottom of the window without one. The frame
 * takes no space until `show()`, and then follows the anchor each frame, so scrolling, layout
 * changes and re-renders around it never move the frame itself.
 */
export const floatHumanCheckFrame = (
  frame: HTMLIFrameElement,
  options: {
    title: string;
    prompt?: string;
    theme?: "light" | "dark";
    anchor?: () => Element | null | undefined;
    over?: boolean;
  },
) => {
  const holder = document.createElement("div");
  holder.setAttribute("role", "dialog");
  holder.setAttribute("aria-label", options.title);
  holder.setAttribute("data-cl-widget", "human-check");
  if (options.theme) holder.setAttribute("data-cl-scheme", options.theme);
  const caption = options.prompt ? document.createElement("p") : undefined;
  if (caption) {
    caption.setAttribute("data-cl-part", "human-check-prompt");
    caption.textContent = options.prompt!;
    caption.hidden = true;
    Object.assign(caption.style, {
      margin: "0 0 6px",
      fontSize: "13px",
      lineHeight: "1.35",
      fontFamily: "system-ui, -apple-system, sans-serif",
      color: options.theme === "dark" ? "#f4f4f5" : "#18181b",
    });
  }
  Object.assign(holder.style, {
    position: "fixed",
    top: "0",
    left: "0",
    zIndex: "2147483647",
    pointerEvents: "none",
  });
  Object.assign(frame.style, {
    border: "0",
    width: `${FRAME_WIDTH}px`,
    maxWidth: "100vw",
    height: "0",
    pointerEvents: "auto",
  });
  holder.append(...(caption ? [caption, frame] : [frame]));
  document.body.append(holder);
  let shown = false;
  let pendingFrame: number | undefined;
  let lastTransform = "";
  let observer: ResizeObserver | undefined;
  const place = () => {
    const anchor = options.anchor?.();
    const rect = anchor?.isConnected ? anchor.getBoundingClientRect() : undefined;
    const view = {
      width: document.documentElement.clientWidth || innerWidth,
      height: innerHeight,
    };
    const { top, left } =
      rect && options.over
        ? { top: rect.top, left: Math.min(Math.max(0, rect.left), view.width - FRAME_WIDTH) }
        : humanCheckPosition(rect, view);
    const transform = `translate(${Math.round(Math.max(0, left))}px, ${Math.round(top)}px)`;
    if (transform !== lastTransform) {
      lastTransform = transform;
      holder.style.transform = transform;
    }
  };
  const schedule = () => {
    if (pendingFrame !== undefined) return;
    pendingFrame = requestAnimationFrame(() => {
      pendingFrame = undefined;
      if (shown) place();
    });
  };
  return {
    /** Shows the frame where the visitor can answer it, scrolling it into view. */
    show: () => {
      if (shown) return;
      shown = true;
      if (caption) {
        caption.hidden = false;
        Object.assign(holder.style, {
          background: options.theme === "dark" ? "#1c1d21" : "#ffffff",
          border:
            options.theme === "dark"
              ? "1px solid rgb(255 255 255 / 0.14)"
              : "1px solid rgb(0 0 0 / 0.12)",
          borderRadius: "8px",
          padding: "10px 12px",
          boxShadow:
            options.theme === "dark"
              ? "0 6px 20px rgb(0 0 0 / 0.45)"
              : "0 6px 20px rgb(0 0 0 / 0.12)",
          pointerEvents: "auto",
        });
      }
      frame.style.height = `${FRAME_HEIGHT}px`;
      place();
      window.addEventListener("scroll", schedule, { capture: true, passive: true });
      window.addEventListener("resize", schedule, { passive: true });
      if (typeof ResizeObserver !== "undefined") {
        observer = new ResizeObserver(schedule);
        observer.observe(document.documentElement);
        const anchor = options.anchor?.();
        if (anchor?.isConnected) observer.observe(anchor);
      }
      // A visitor who can't see the check can't answer it.
      const anchor = options.anchor?.();
      (anchor?.isConnected ? anchor : holder).scrollIntoView?.({ block: "nearest" });
    },
    remove: () => {
      shown = false;
      if (pendingFrame !== undefined) {
        cancelAnimationFrame(pendingFrame);
        pendingFrame = undefined;
      }
      window.removeEventListener("scroll", schedule, { capture: true });
      window.removeEventListener("resize", schedule);
      observer?.disconnect();
      observer = undefined;
      holder.remove();
    },
  };
};

/** Runs CalmLens's human check in a frame added to the page, resolving with its token. */
export const browserHumanCheck =
  (
    options: {
      cdnBaseUrl?: string;
      title?: string;
      prompt?: string;
      /** The uploader's colour scheme; the page's or the visitor's when not given. */
      theme?: () => "light" | "dark" | undefined;
      /** The uploader's element, which the frame shows below. */
      anchor?: () => Element | null | undefined;
      /** Cancels and removes the floating human check when aborted. */
      signal?: AbortSignal;
    } = {},
  ): HumanCheckRunner =>
  async (required) => {
    if (options.signal?.aborted) throw new Error("The human check was cancelled");
    const title = options.title ?? DEFAULT_MESSAGES.humanCheck;
    const prompt = options.prompt ?? DEFAULT_MESSAGES.humanCheckPrompt;
    const theme = options.theme?.() ?? pageColorScheme(options.anchor?.());
    let floating: ReturnType<typeof floatHumanCheckFrame> | undefined;
    const check = renderHumanCheck({
      cdnBaseUrl: options.cdnBaseUrl,
      theme,
      title,
      action: required.action as HumanCheckAction,
      appearance: humanCheckAppearance(required.mode),
      // Called during rendering for `always`, before the frame floats; shown below then.
      onInteractive: () => floating?.show(),
    });
    floating = floatHumanCheckFrame(check.frame, {
      title,
      prompt,
      theme,
      anchor: options.anchor,
    });
    if (check.frame.dataset.clInteractive !== undefined) floating.show();
    const onAbort = () => {
      check.remove();
      floating.remove();
    };
    options.signal?.addEventListener("abort", onAbort, { once: true });
    try {
      return await check.token();
    } finally {
      options.signal?.removeEventListener("abort", onAbort);
      check.remove();
      floating.remove();
    }
  };
