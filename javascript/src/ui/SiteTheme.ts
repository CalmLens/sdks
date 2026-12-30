// A site's saved theme, shared by the comments widget (it arrives with each thread) and the
// project (`GET /v1/projects/:projectId/theme`). Its colours are worked out for contrast
// (`ThemeColors.ts`) and set on the component as `--calmlens-theme-*` custom properties, which the
// stylesheets' zero-specificity `--calmlens-*` defaults read, so a page's own `--calmlens-*`
// values still win. An `auto` theme follows the light or dark scheme of the page around the
// component as it changes. A theme with a font loads that font's Google Fonts stylesheet; one
// without loads nothing and keeps the page's font.

import type { SiteTheme, SiteThemeFont } from "../contract/SiteTheme";
import { isSafeHttpsUrl } from "./SafeUrl";
import {
  type ColorScheme,
  colorSchemeOf,
  THEME_PROPERTY_NAMES,
  themeProperties,
} from "./ThemeColors";

export type { SiteTheme, SiteThemeFont };

/**
 * Adds a font's stylesheet to the page once. It goes in the document's head, not the component:
 * fonts a shadow root's styles declare don't load.
 */
const loadFont = (font: NonNullable<SiteThemeFont>) => {
  const head = globalThis.document?.head;
  if (!head || !isSafeHttpsUrl(font.stylesheet)) return;
  for (const link of head.querySelectorAll<HTMLLinkElement>("link[data-calmlens-font]"))
    if (link.getAttribute("href") === font.stylesheet) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = font.stylesheet;
  link.dataset.calmlensFont = font.family;
  head.append(link);
};

/**
 * Loads `font` once the element's styles apply, unless the page's own CSS gives the element another
 * font, so readers' browsers don't fetch a font from Google Fonts that nothing shows. Without the
 * components' stylesheet, or outside a browser, it loads at once.
 */
const loadFontIfUsed = (element: HTMLElement, font: NonNullable<SiteThemeFont>) => {
  const check = () => {
    if (typeof getComputedStyle === "function") {
      // Gone before its styles applied: nothing shows the font.
      if (!element.isConnected) return;
      const style = getComputedStyle(element);
      const styled =
        style
          .getPropertyValue(
            element.dataset.clWidget === "comments"
              ? "--calmlens-comments-font"
              : "--calmlens-radius",
          )
          .trim() !== "";
      if (styled && !style.fontFamily.includes(font.family)) return;
    }
    loadFont(font);
  };
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(check);
  else check();
};

const DARK_QUERY = "(prefers-color-scheme: dark)";

const visitorScheme = (): ColorScheme =>
  globalThis.matchMedia?.(DARK_QUERY).matches ? "dark" : "light";

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

const linearToSrgb = (c: number) =>
  c <= 0.0031308 ? 12.92 * c : 1.055 * Math.max(0, c) ** (1 / 2.4) - 0.055;

const srgbToLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

const linearRgbToHex = (r: number, g: number, b: number) =>
  `#${[r, g, b]
    .map((c) =>
      Math.round(clamp01(linearToSrgb(c)) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;

const parseAlpha = (raw: string | undefined): number => {
  if (raw === undefined || raw === "none") return 1;
  return raw.endsWith("%") ? Number.parseFloat(raw) / 100 : Number.parseFloat(raw);
};

const parseChannel = (raw: string, percentScale = 1): number => {
  if (raw === "none") return 0;
  return raw.endsWith("%") ? (Number.parseFloat(raw) / 100) * percentScale : Number.parseFloat(raw);
};

const parseAngleDeg = (raw: string): number => {
  if (raw === "none") return 0;
  const val = Number.parseFloat(raw);
  if (raw.endsWith("rad")) return (val * 180) / Math.PI;
  if (raw.endsWith("turn")) return val * 360;
  if (raw.endsWith("grad")) return val * 0.9;
  return val;
};

const oklabToHex = (L: number, a: number, b: number) => {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  return linearRgbToHex(
    +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  );
};

/** A computed `rgb()`, `rgba()`, CSS Color 4 (`oklch`, `oklab`, `color(srgb/display-p3)`), or hex colour as hex with opacity. */
const parseComputedColor = (value: string): { hex: string; alpha: number } | undefined => {
  const trimmed = value.trim();
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) return { hex: trimmed, alpha: 1 };
  const rgbMatch =
    /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i.exec(trimmed);
  if (rgbMatch) {
    const hex = `#${rgbMatch
      .slice(1, 4)
      .map((channel) => Math.round(Number(channel)).toString(16).padStart(2, "0"))
      .join("")}`;
    return { hex, alpha: parseAlpha(rgbMatch[4]) };
  }
  const oklchMatch =
    /^oklch\(\s*([^\s/]+)\s+([^\s/]+)\s+([^\s/)]+)(?:\s*\/\s*([^\s)]+))?\s*\)$/i.exec(trimmed);
  if (oklchMatch) {
    const L = parseChannel(oklchMatch[1]!);
    const C = parseChannel(oklchMatch[2]!, 0.4);
    const H = (parseAngleDeg(oklchMatch[3]!) * Math.PI) / 180;
    return {
      hex: oklabToHex(L, C * Math.cos(H), C * Math.sin(H)),
      alpha: parseAlpha(oklchMatch[4]),
    };
  }
  const oklabMatch =
    /^oklab\(\s*([^\s/]+)\s+([^\s/]+)\s+([^\s/)]+)(?:\s*\/\s*([^\s)]+))?\s*\)$/i.exec(trimmed);
  if (oklabMatch) {
    const L = parseChannel(oklabMatch[1]!);
    const a = parseChannel(oklabMatch[2]!, 0.4);
    const b = parseChannel(oklabMatch[3]!, 0.4);
    return { hex: oklabToHex(L, a, b), alpha: parseAlpha(oklabMatch[4]) };
  }
  const colorMatch =
    /^color\(\s*(srgb|display-p3)\s+([^\s/]+)\s+([^\s/]+)\s+([^\s/)]+)(?:\s*\/\s*([^\s)]+))?\s*\)$/i.exec(
      trimmed,
    );
  if (colorMatch) {
    const space = colorMatch[1]!.toLowerCase();
    const r = parseChannel(colorMatch[2]!);
    const g = parseChannel(colorMatch[3]!);
    const b = parseChannel(colorMatch[4]!);
    const alpha = parseAlpha(colorMatch[5]);
    if (space === "srgb") {
      const hex = `#${[r, g, b]
        .map((c) =>
          Math.round(clamp01(c) * 255)
            .toString(16)
            .padStart(2, "0"),
        )
        .join("")}`;
      return { hex, alpha };
    }
    const lr = srgbToLinear(r);
    const lg = srgbToLinear(g);
    const lb = srgbToLinear(b);
    return {
      hex: linearRgbToHex(
        1.2249401763 * lr - 0.2249401763 * lg,
        -0.0420569547 * lr + 1.0420569547 * lg,
        -0.0196375546 * lr - 0.0786360456 * lg + 1.0982736002 * lb,
      ),
      alpha,
    };
  }
  return undefined;
};

/**
 * The colour scheme of the page where `element` sits, which the widgets draw an `auto` theme in:
 * they paint no background of their own, so their text must read on the page's. It's the scheme
 * of the nearest mostly opaque background behind the element, such as a dark card or a body a
 * page's dark mode colours. With none, the page shows its canvas, which is dark only where the
 * page's `color-scheme` allows it: `dark` alone gives dark, `light dark` follows the visitor's
 * setting, and a page that declares neither stays light whatever the visitor's setting.
 */
export const pageColorScheme = (element?: Element | null): ColorScheme => {
  if (typeof document === "undefined" || typeof getComputedStyle !== "function")
    return visitorScheme();
  for (
    let node: Element | null = element?.parentElement ?? document.body;
    node;
    node = node.parentElement
  ) {
    const color = parseComputedColor(getComputedStyle(node).backgroundColor ?? "");
    if (color && color.alpha >= 0.5) return colorSchemeOf(color.hex) ?? "light";
  }
  const declared = (getComputedStyle(document.documentElement).colorScheme ?? "").split(/\s+/);
  const dark = declared.includes("dark");
  if (dark && declared.includes("light")) return visitorScheme();
  return dark ? "dark" : "light";
};

/**
 * The scheme `theme` is drawn in on `element`: its own, or for `auto` the page's around the
 * element (`pageColorScheme`).
 */
export const siteColorScheme = (
  theme: Pick<SiteTheme, "colorScheme">,
  element?: Element | null,
): ColorScheme => (theme.colorScheme === "auto" ? pageColorScheme(element) : theme.colorScheme);

/** Stops following the page's scheme, per element. */
const stopFollowing = new WeakMap<HTMLElement, () => void>();

const IGNORED_ATTRIBUTES = new Set(["tabindex", "inert"]);
const isRelevantMutation = (record: MutationRecord) => {
  const name = record.attributeName;
  if (!name) return true;
  if (
    IGNORED_ATTRIBUTES.has(name) ||
    name.startsWith("aria-") ||
    name.startsWith("data-calmlens-") ||
    name.startsWith("data-base-ui-")
  ) {
    return false;
  }
  return true;
};

const BACKGROUND_TRANSITION_PROPERTIES = new Set([
  "",
  "background-color",
  "background",
  "all",
  "color-scheme",
]);

const isBackgroundTransition = (event: Event) => {
  const propertyName = (event as { propertyName?: unknown }).propertyName;
  return typeof propertyName !== "string" || BACKGROUND_TRANSITION_PROPERTIES.has(propertyName);
};

const autoSubscribers = new Set<() => void>();
let pageObserver: MutationObserver | undefined;
let stopPageTransitions: (() => void) | undefined;
let scheduledFollow = false;

const notifyAutoSubscribers = () => {
  if (scheduledFollow) return;
  scheduledFollow = true;
  queueMicrotask(() => {
    scheduledFollow = false;
    for (const callback of autoSubscribers) callback();
  });
};

const subscribePageAttributes = (callback: () => void): (() => void) => {
  autoSubscribers.add(callback);
  if (typeof document !== "undefined") {
    if (!pageObserver && typeof MutationObserver !== "undefined") {
      pageObserver = new MutationObserver((records) => {
        if (records.some(isRelevantMutation)) notifyAutoSubscribers();
      });
      for (const node of [document.documentElement, document.body]) {
        if (node) pageObserver.observe(node, { attributes: true });
      }
    }
    if (!stopPageTransitions) {
      let transitionFrame: number | undefined;
      const onTransition = (event: Event) => {
        if (!isBackgroundTransition(event)) return;
        notifyAutoSubscribers();
        if (transitionFrame !== undefined) globalThis.cancelAnimationFrame?.(transitionFrame);
        transitionFrame = globalThis.requestAnimationFrame?.(() => {
          transitionFrame = undefined;
          notifyAutoSubscribers();
        });
      };
      const targets: EventTarget[] = [document];
      for (const node of [document.documentElement, document.body]) {
        if (node) targets.push(node);
      }
      for (const target of targets) {
        target.addEventListener("transitionend", onTransition);
        target.addEventListener("transitioncancel", onTransition);
      }
      stopPageTransitions = () => {
        if (transitionFrame !== undefined) {
          globalThis.cancelAnimationFrame?.(transitionFrame);
          transitionFrame = undefined;
        }
        for (const target of targets) {
          target.removeEventListener("transitionend", onTransition);
          target.removeEventListener("transitioncancel", onTransition);
        }
      };
    }
  }
  return () => {
    autoSubscribers.delete(callback);
    if (autoSubscribers.size === 0) {
      pageObserver?.disconnect();
      pageObserver = undefined;
      stopPageTransitions?.();
      stopPageTransitions = undefined;
    }
  };
};

const setProperties = (element: HTMLElement, theme: SiteTheme, font: SiteThemeFont) => {
  const scheme = siteColorScheme(theme, element);
  for (const name of THEME_PROPERTY_NAMES) element.style.removeProperty(name);
  for (const [name, value] of Object.entries(themeProperties(theme, scheme, font))) {
    element.style.setProperty(name, value);
  }
  element.dataset.clScheme = scheme;
};

/**
 * Applies a site theme and its font to a component's element, replacing the ones before;
 * `undefined` clears them.
 */
export const applySiteTheme = (
  element: HTMLElement,
  theme: SiteTheme | undefined,
  font: SiteThemeFont = null,
) => {
  stopFollowing.get(element)?.();
  stopFollowing.delete(element);
  if (!theme) {
    for (const name of THEME_PROPERTY_NAMES) element.style.removeProperty(name);
    delete element.dataset.clScheme;
    return;
  }
  setProperties(element, theme, font);
  if (font) loadFontIfUsed(element, font);
  if (theme.colorScheme !== "auto") return;
  // An `auto` theme follows the page: its own light/dark switch, which changes a class or an
  // attribute on the root or the body, and the visitor's setting, which a page's styles follow.
  const follow = () => {
    if (siteColorScheme(theme, element) !== element.dataset.clScheme)
      setProperties(element, theme, font);
  };
  const query = globalThis.matchMedia?.(DARK_QUERY);
  query?.addEventListener("change", follow);
  const unsubscribePage = subscribePageAttributes(follow);
  let elementFrame: number | undefined;
  const onElementTransition = (event: Event) => {
    if (!isBackgroundTransition(event)) return;
    follow();
    if (elementFrame !== undefined) globalThis.cancelAnimationFrame?.(elementFrame);
    elementFrame = globalThis.requestAnimationFrame?.(() => {
      elementFrame = undefined;
      follow();
    });
  };
  element.addEventListener("transitionend", onElementTransition);
  element.addEventListener("transitioncancel", onElementTransition);
  // The page's own styles can arrive after the widget, and the element moves into the page
  // after it's themed: look again once things settle.
  const settle = globalThis.requestAnimationFrame?.(follow);
  stopFollowing.set(element, () => {
    query?.removeEventListener("change", follow);
    element.removeEventListener("transitionend", onElementTransition);
    element.removeEventListener("transitioncancel", onElementTransition);
    unsubscribePage();
    if (settle !== undefined) globalThis.cancelAnimationFrame?.(settle);
    if (elementFrame !== undefined) globalThis.cancelAnimationFrame?.(elementFrame);
  });
};
