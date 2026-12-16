// The uploader's human check in a browser: when the uploader's site asks visitors for one, CalmLens's
// check runs in a CDN frame, hidden unless the visitor needs to click. The frame shows just below
// the uploader it's for (or at the bottom of the window without one), above the page, and follows
// the uploader as the page scrolls. It stays in one place in the document, a child of `<body>`,
// because moving a frame reloads it, which would start the check again. `UploadController` uses it
// by default wherever there is a page; React Native apps pass their own `humanCheck`.

import { autoUpdate, computePosition, flip, offset, shift } from "@floating-ui/dom";
import type { CalmLensAppClientOptions } from "../client/CalmLensTypes";
import type { HumanCheckAction } from "../contract/HumanCheck";
import { humanCheckAppearance } from "../contract/HumanCheck";
import { renderHumanCheck } from "./comments/HumanCheck";
import { pageColorScheme } from "./SiteTheme";

const DEFAULT_HUMAN_CHECK_TITLE = "Human check";
const DEFAULT_HUMAN_CHECK_PROMPT = "Confirm you're human to upload.";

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
 * Floats a human check's `frame` above the page in a holder added to `<body>` using the browser
 * Top Layer (`popover="manual"`) when available and `@floating-ui/dom` for collision-aware
 * positioning relative to `anchor` (including `visualViewport` and scrolling ancestors).
 */
export const floatHumanCheckFrame = (
  frame: HTMLIFrameElement,
  options: {
    title: string;
    prompt?: string;
    theme?: "light" | "dark";
    anchor?: () => Element | null | undefined;
    over?: boolean;
    onCancel?: () => void;
  },
) => {
  const holder = document.createElement("div");
  holder.setAttribute("data-cl-widget", "human-check");
  if (options.theme) holder.setAttribute("data-cl-scheme", options.theme);
  const supportsPopover =
    typeof holder.showPopover === "function" && typeof holder.hidePopover === "function";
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
    right: "auto",
    bottom: "auto",
    margin: "0",
    padding: "0",
    border: "0",
    background: "transparent",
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
  let lastTransform = "";
  let stopAutoUpdate: (() => void) | undefined;
  let previousFocus: HTMLElement | null = null;
  let placingAnchor: Element | null = null;

  const applyTransform = (left: number, top: number) => {
    const transform = `translate(${Math.round(Math.max(0, left))}px, ${Math.round(top)}px)`;
    if (transform !== lastTransform) {
      lastTransform = transform;
      holder.style.transform = transform;
    }
  };

  const placeFallback = () => {
    const vv = window.visualViewport;
    const width = vv?.width ?? (document.documentElement.clientWidth || innerWidth);
    const height = vv?.height ?? innerHeight;
    const offsetTop = vv?.offsetTop ?? 0;
    const offsetLeft = vv?.offsetLeft ?? 0;
    const { top, left } = humanCheckPosition(undefined, { width, height });
    applyTransform(offsetLeft + left, offsetTop + top);
  };

  const placeAnchor = async (anchor: Element) => {
    if (!shown || !anchor.isConnected) {
      placeFallback();
      return;
    }
    const rect = anchor.getBoundingClientRect();
    if (options.over) {
      const vv = window.visualViewport;
      const width = vv?.width ?? (document.documentElement.clientWidth || innerWidth);
      applyTransform(Math.min(Math.max(0, rect.left), Math.max(0, width - FRAME_WIDTH)), rect.top);
      return;
    }
    try {
      const { x, y } = await computePosition(anchor, holder, {
        strategy: "fixed",
        placement: "bottom-start",
        middleware: [offset(GAP), flip(), shift({ padding: 8 })],
      });
      if (!shown) return;
      // In DOM-less test runners where rects are 0x0, align cleanly via humanCheckPosition.
      const holderRect = holder.getBoundingClientRect();
      if (holderRect.width === 0 && holderRect.height === 0) {
        const view = {
          width: document.documentElement.clientWidth || innerWidth,
          height: innerHeight,
        };
        const pos = humanCheckPosition(rect, view);
        applyTransform(pos.left, pos.top);
      } else {
        applyTransform(x, y);
      }
    } catch {
      placeFallback();
    }
  };

  const syncPositioning = () => {
    const anchor = options.anchor?.() ?? null;
    const nextAnchor = anchor?.isConnected ? anchor : null;
    if (nextAnchor !== placingAnchor) {
      stopAutoUpdate?.();
      stopAutoUpdate = undefined;
      placingAnchor = nextAnchor;
      if (nextAnchor) {
        let raf = 0;
        let positioned = false;
        const schedule = () => {
          if (!positioned || typeof requestAnimationFrame !== "function") {
            positioned = true;
            void placeAnchor(nextAnchor);
            return;
          }
          if (raf) return;
          raf = requestAnimationFrame(() => {
            raf = 0;
            void placeAnchor(nextAnchor);
          });
        };
        const stopAuto = autoUpdate(nextAnchor, holder, schedule);
        stopAutoUpdate = () => {
          if (raf) {
            cancelAnimationFrame(raf);
            raf = 0;
          }
          stopAuto();
        };
      } else {
        const onViewport = () => placeFallback();
        window.addEventListener("resize", onViewport, { passive: true });
        window.visualViewport?.addEventListener("resize", onViewport, { passive: true });
        window.visualViewport?.addEventListener("scroll", onViewport, { passive: true });
        placeFallback();
        stopAutoUpdate = () => {
          window.removeEventListener("resize", onViewport);
          window.visualViewport?.removeEventListener("resize", onViewport);
          window.visualViewport?.removeEventListener("scroll", onViewport);
        };
      }
    } else if (nextAnchor) {
      void placeAnchor(nextAnchor);
    } else {
      placeFallback();
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (!shown || event.key !== "Escape") return;
    event.preventDefault();
    options.onCancel?.();
  };

  return {
    /** Shows the frame where the visitor can answer it, scrolling it into view. */
    show: () => {
      if (shown) return;
      shown = true;
      previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      holder.setAttribute("role", "dialog");
      holder.setAttribute("aria-label", options.title);
      holder.tabIndex = -1;
      if (caption) {
        caption.hidden = false;
        Object.assign(holder.style, {
          background: options.theme === "dark" ? "#1c1d21" : "#ffffff",
          border:
            options.theme === "dark"
              ? "1px solid var(--calmlens-border, rgb(255 255 255 / 0.16))"
              : "1px solid var(--calmlens-border, rgb(0 0 0 / 0.16))",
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
      if (supportsPopover) {
        holder.setAttribute("popover", "manual");
        try {
          holder.showPopover();
        } catch {
          // Ignore if detached or unsupported in simulated DOM.
        }
      }
      document.addEventListener("keydown", onKeyDown);
      syncPositioning();
      const anchor = options.anchor?.();
      (anchor?.isConnected ? anchor : holder).scrollIntoView?.({ block: "nearest" });
      frame.focus?.({ preventScroll: true });
      if (document.activeElement !== frame) holder.focus?.({ preventScroll: true });
    },
    remove: () => {
      const wasShown = shown;
      shown = false;
      document.removeEventListener("keydown", onKeyDown);
      stopAutoUpdate?.();
      stopAutoUpdate = undefined;
      placingAnchor = null;
      if (supportsPopover) {
        try {
          holder.hidePopover();
        } catch {
          // Ignore if already closed.
        }
        holder.removeAttribute("popover");
      }
      holder.remove();
      if (wasShown && previousFocus?.isConnected) {
        previousFocus.focus?.({ preventScroll: true });
      }
      previousFocus = null;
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
      /** Called when an invisible human check asks the visitor to interact. */
      onInteractive?: () => void;
    } = {},
  ): HumanCheckRunner =>
  async (required) => {
    if (options.signal?.aborted) throw new Error("The human check was cancelled");
    const title = options.title ?? DEFAULT_HUMAN_CHECK_TITLE;
    const prompt = options.prompt ?? DEFAULT_HUMAN_CHECK_PROMPT;
    const theme = options.theme?.() ?? pageColorScheme(options.anchor?.());
    let floating: ReturnType<typeof floatHumanCheckFrame> | undefined;
    const check = renderHumanCheck({
      cdnBaseUrl: options.cdnBaseUrl,
      theme,
      title,
      action: required.action as HumanCheckAction,
      appearance: humanCheckAppearance(required.mode),
      // Called during rendering for `always`, before the frame floats; shown below then.
      onInteractive: () => {
        floating?.show();
        options.onInteractive?.();
      },
    });
    const cleanup = () => {
      check.remove();
      floating?.remove();
    };
    floating = floatHumanCheckFrame(check.frame, {
      title,
      prompt,
      theme,
      anchor: options.anchor,
      onCancel: cleanup,
    });
    if (check.frame.dataset.clInteractive !== undefined) {
      floating.show();
      options.onInteractive?.();
    }
    options.signal?.addEventListener("abort", cleanup, { once: true });
    try {
      return await check.token();
    } finally {
      options.signal?.removeEventListener("abort", cleanup);
      cleanup();
    }
  };
