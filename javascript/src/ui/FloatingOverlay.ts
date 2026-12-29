// Shared Top Layer (`popover="manual"`) + `@floating-ui/dom` positioning helper used across
// BrowserHumanCheck, Comments menus, MentionMenu, and Chat reaction choices.

import { autoUpdate, computePosition, flip, offset, type Placement, shift } from "@floating-ui/dom";

/** Whether `element` supports the native HTML Popover API. */
export const supportsPopover = (element: HTMLElement): boolean =>
  typeof element.showPopover === "function" && typeof element.hidePopover === "function";

/** Whether the browser supports implicit CSS anchor positioning with `showPopover({ source })`. */
export const supportsImplicitPopoverAnchor = (element: HTMLElement): boolean =>
  supportsPopover(element) &&
  typeof CSS !== "undefined" &&
  typeof ToggleEvent !== "undefined" &&
  "source" in ToggleEvent.prototype &&
  CSS.supports("position-area: block-end") &&
  CSS.supports("position-try-fallbacks: flip-block");

/**
 * Promotes `panel` to the browser Top Layer using `popover="manual"`.
 * Returns `true` when implicit CSS anchor positioning handled placement (so JS positioning can be skipped).
 */
export const showTopLayer = (
  panel: HTMLElement,
  options: { source?: HTMLElement; useImplicitAnchor?: boolean } = {},
): boolean => {
  if (!supportsPopover(panel)) return false;
  if (!panel.hasAttribute("popover")) {
    panel.setAttribute("popover", "manual");
  }
  const implicit = Boolean(
    options.useImplicitAnchor && options.source && supportsImplicitPopoverAnchor(panel),
  );
  try {
    if (implicit && options.source) {
      (panel.showPopover as (opts?: { source?: HTMLElement }) => void)({ source: options.source });
    } else {
      panel.showPopover();
    }
  } catch {
    // Ignore if already open, detached, or unsupported in simulated DOM.
    return false;
  }
  return implicit;
};

/** Closes `panel`'s Top Layer popover and clears inline positioning styles. */
export const hideTopLayer = (
  panel: HTMLElement,
  options: { removeAttribute?: boolean } = {},
): void => {
  if (supportsPopover(panel)) {
    try {
      panel.hidePopover();
    } catch {
      // Ignore if already closed or unsupported in simulated DOM.
    }
    if (options.removeAttribute) panel.removeAttribute("popover");
  }
  panel.style.left = "";
  panel.style.top = "";
  panel.style.right = "";
  panel.style.bottom = "";
  panel.style.margin = "";
  panel.style.minWidth = "";
};

/**
 * Runs `place()` synchronously on first trigger and throttles subsequent `autoUpdate` callbacks
 * with `requestAnimationFrame`. Returns a cleanup function that cancels pending rAF and stops `autoUpdate`.
 */
export const scheduleAutoUpdate = (
  anchor: Element,
  panel: HTMLElement,
  place: () => void | Promise<void>,
): (() => void) => {
  if (typeof window === "undefined") {
    void place();
    return () => {};
  }
  let raf = 0;
  let positioned = false;
  const schedule = () => {
    if (!positioned || typeof requestAnimationFrame !== "function") {
      positioned = true;
      void place();
      return;
    }
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      void place();
    });
  };
  const stopAuto = autoUpdate(anchor, panel, schedule);
  return () => {
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
    stopAuto();
  };
};

export interface FloatingOverlayOptions {
  placement?: Placement;
  offset?: number;
  padding?: number;
  /** Sets `panel.style.minWidth` to match `anchor`'s width. */
  matchWidth?: boolean;
  /** Uses CSS `showPopover({ source })` when supported instead of JS positioning. */
  useImplicitAnchor?: boolean;
  /** Optional predicate checked before applying async computed coordinates. */
  isActive?: () => boolean;
}

/**
 * Opens `panel` in the Top Layer anchored to `anchor` with collision-aware `@floating-ui/dom`
 * positioning. Returns a cleanup function that stops updates and closes the popover.
 */
export const mountFloatingOverlay = (
  anchor: Element,
  panel: HTMLElement,
  options: FloatingOverlayOptions = {},
): (() => void) => {
  const {
    placement = "bottom-start",
    offset: offsetPx = 6,
    padding = 8,
    matchWidth = false,
    useImplicitAnchor = false,
    isActive = () => true,
  } = options;

  const implicit = showTopLayer(panel, {
    source:
      typeof HTMLElement !== "undefined" && anchor instanceof HTMLElement ? anchor : undefined,
    useImplicitAnchor,
  });

  if (implicit) {
    panel.style.left = "";
    panel.style.top = "";
    panel.style.right = "";
    panel.style.bottom = "";
    panel.style.margin = "";
    return () => {
      hideTopLayer(panel);
    };
  }

  let stopped = false;
  const place = async () => {
    if (stopped || !isActive() || !anchor.isConnected || !panel.isConnected) return;
    const rect = panel.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return;
    if (matchWidth) {
      const anchorWidth = anchor.getBoundingClientRect().width;
      if (anchorWidth > 0) panel.style.minWidth = `${Math.round(anchorWidth)}px`;
    }
    try {
      const { x, y } = await computePosition(anchor, panel, {
        strategy: "fixed",
        placement,
        middleware: [offset(offsetPx), flip(), shift({ padding })],
      });
      if (stopped || !isActive()) return;
      Object.assign(panel.style, {
        left: `${Math.round(x)}px`,
        top: `${Math.round(y)}px`,
        right: "auto",
        bottom: "auto",
        margin: "0",
      });
    } catch {
      // Fall back to default CSS placement.
    }
  };

  const stopAuto = scheduleAutoUpdate(anchor, panel, place);
  return () => {
    stopped = true;
    stopAuto();
    hideTopLayer(panel);
  };
};
