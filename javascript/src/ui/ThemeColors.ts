// A site theme's colours, worked out so every pair the comments widget and the uploader draw is
// readable. A theme sets a light and a dark palette, each a primary and a surface colour; the
// widgets have no background of their own, so text, muted text and borders are worked out against
// each scheme's usual page background and the surface. Text, muted text and links reach WCAG AA's
// 4.5:1 on both, focus rings reach 3:1, borders keep subtle contrast on both, and text on the
// primary colour is black or white, whichever has more contrast. A colour that falls short is
// moved towards black or white until it reaches the ratio. No dependencies and no DOM, so the
// portal's theme preview draws with exactly these values (`@calmlens/sdk/theme`).

/** One scheme's colours; `null` keeps the scheme's default. */
export interface ThemePaletteInput {
  primary: string | null;
  surface: string | null;
}

/** The theme fields the colours come from. */
export interface ThemeInput {
  colorScheme: "auto" | "light" | "dark";
  light: ThemePaletteInput;
  dark: ThemePaletteInput;
  radius: number | null;
}

/** A theme's font as the widgets draw it: its CSS `font-family`, with fallbacks of its kind. */
export interface ThemeFont {
  stack: string;
}

/** A colour scheme the widgets are drawn in; `auto` themes take the visitor's. */
export type ColorScheme = "light" | "dark";

/** WCAG AA's minimum contrast for text. */
export const WCAG_TEXT_CONTRAST = 4.5;
/** WCAG AA's minimum contrast for focus rings and active control outlines. */
export const WCAG_NON_TEXT_CONTRAST = 3;
/** Subtle minimum contrast for structural and field borders so they stay clear without turning heavy on light themes. */
const BORDER_CONTRAST = 1.22;
/** The contrast body text aims for where it can (WCAG AAA). */
const BODY_TEXT_CONTRAST = 7;

type Rgb = readonly [number, number, number];

const BLACK = "#000000";
const WHITE = "#ffffff";

/** The colours each scheme uses where a theme leaves its value `null`. */
export const SCHEME_COLORS = {
  light: {
    primary: "#635bff",
    background: WHITE,
    surface: WHITE,
    text: "#1f2328",
    danger: "#e5484d",
  },
  dark: {
    primary: "#8f88ff",
    background: "#16171a",
    surface: "#1c1d21",
    text: "#ececef",
    danger: "#ff6369",
  },
} as const satisfies Record<ColorScheme, Record<string, string>>;

/** The default corner radius, in pixels. */
export const DEFAULT_RADIUS = 12;

const parseHex = (color: string): Rgb | null => {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim())?.[1];
  if (!hex) return null;
  const full = hex.length === 3 ? [...hex].map((digit) => digit + digit).join("") : hex;
  return [0, 2, 4].map((start) => Number.parseInt(full.slice(start, start + 2), 16)) as never;
};

const formatHex = (rgb: Rgb) =>
  `#${rgb.map((channel) => Math.round(channel).toString(16).padStart(2, "0")).join("")}`;

const luminanceOf = (rgb: Rgb) => {
  const [red, green, blue] = rgb.map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }) as unknown as Rgb;
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};

/** WCAG relative luminance of a hex colour, from 0 (black) to 1 (white); null if it isn't hex. */
export const relativeLuminance = (color: string): number | null => {
  const rgb = parseHex(color);
  return rgb ? luminanceOf(rgb) : null;
};

/** The WCAG contrast ratio of two hex colours, from 1 to 21; null if either isn't hex. */
export const contrastRatio = (first: string, second: string): number | null => {
  const a = relativeLuminance(first);
  const b = relativeLuminance(second);
  if (a === null || b === null) return null;
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
};

/** `first` mixed with `second`, `weight` of the way from `second` to `first`, as hex. */
export const mixColors = (first: string, second: string, weight: number): string => {
  const a = parseHex(first);
  const b = parseHex(second);
  if (!a || !b) return first;
  return formatHex(a.map((channel, index) => channel * weight + b[index]! * (1 - weight)) as never);
};

/** Black or white, whichever has the higher contrast on `background`. */
export const textOnColor = (background: string): string => {
  const onWhite = contrastRatio(BLACK, background) ?? 21;
  const onBlack = contrastRatio(WHITE, background) ?? 21;
  return onWhite >= onBlack ? BLACK : WHITE;
};

const lowestContrast = (color: string, backgrounds: readonly string[]) =>
  Math.min(...backgrounds.map((background) => contrastRatio(color, background) ?? 21));

const ADJUST_STEPS = 64;

/**
 * `color` if it reaches `minimum` contrast on every one of `backgrounds`; otherwise the least
 * change towards black or white (whichever reads better on them) that does, ending at black or
 * white itself when nothing short of that is enough.
 */
export const ensureContrast = (
  color: string,
  backgrounds: readonly string[],
  minimum: number,
): string => {
  if (!parseHex(color)) return color;
  if (lowestContrast(color, backgrounds) >= minimum) return color;
  const target =
    lowestContrast(BLACK, backgrounds) >= lowestContrast(WHITE, backgrounds) ? BLACK : WHITE;
  for (let step = 1; step < ADJUST_STEPS; step++) {
    const candidate = mixColors(target, color, step / ADJUST_STEPS);
    if (lowestContrast(candidate, backgrounds) >= minimum) return candidate;
  }
  return target;
};

/** Luminance above which black text reads better than white: a light background. */
const LIGHT_LUMINANCE = 0.179;

/** The scheme a colour belongs to: `light` when dark text reads on it; undefined if it isn't hex. */
export const colorSchemeOf = (color: string): ColorScheme | undefined => {
  const luminance = relativeLuminance(color);
  if (luminance === null) return undefined;
  return luminance > LIGHT_LUMINANCE ? "light" : "dark";
};

/** Every colour the widgets draw with, worked out for one scheme. */
export interface ThemeColors {
  scheme: ColorScheme;
  /** The scheme's usual page background: behind menus and dialogs, and what colours are checked against. */
  background: string;
  /** Background for popovers, menus, fields and cards. */
  surface: string;
  text: string;
  muted: string;
  border: string;
  /** Interactive control borders (inputs, selects, buttons), meeting WCAG 3:1 non-text contrast. */
  controlBorder: string;
  /** Buttons and highlights. */
  primary: string;
  /** Text on `primary`: black or white. */
  primaryText: string;
  /** The primary colour where it is text, such as a pressed like. */
  link: string;
  focusRing: string;
  danger: string;
}

/** The schemes a theme is drawn in: `auto` follows the visitor, so both. */
export const themeSchemes = (theme: Pick<ThemeInput, "colorScheme">) =>
  (theme.colorScheme === "auto" ? ["light", "dark"] : [theme.colorScheme]) as ColorScheme[];

/**
 * Body text for `background`: the scheme's own text colour where it reads well there, otherwise
 * black or white, softened a little towards the background where that still reads well.
 */
const bodyTextOn = (background: string, schemeText: string) => {
  if ((contrastRatio(schemeText, background) ?? 0) >= BODY_TEXT_CONTRAST) return schemeText;
  const plain = textOnColor(background);
  const soft = mixColors(plain, background, 0.9);
  if ((contrastRatio(soft, background) ?? 0) >= BODY_TEXT_CONTRAST) return soft;
  return ensureContrast(plain, [background], WCAG_TEXT_CONTRAST);
};

/** The colours the widgets draw `theme` with in `scheme`, from that scheme's palette. */
export const resolveThemeColors = (theme: ThemeInput, scheme: ColorScheme): ThemeColors => {
  const defaults = SCHEME_COLORS[scheme];
  const palette = theme[scheme];
  const pick = (value: string | null, fallback: string) => {
    const rgb = value ? parseHex(value) : null;
    return rgb ? formatHex(rgb) : fallback;
  };
  const background = defaults.background;
  const firstText = bodyTextOn(background, defaults.text);
  let surface = pick(palette.surface, defaults.surface);
  let text = ensureContrast(firstText, [background, surface], WCAG_TEXT_CONTRAST);
  if (lowestContrast(text, [background, surface]) < WCAG_TEXT_CONTRAST) {
    // No text colour reads on both (a mid-grey surface, say): surfaces use the scheme's default.
    surface = defaults.surface;
    text = firstText;
  }
  const grounds = [background, surface];
  const primary = pick(palette.primary, defaults.primary);
  return {
    scheme,
    background,
    surface,
    text,
    muted: ensureContrast(mixColors(text, background, 0.72), grounds, WCAG_TEXT_CONTRAST),
    border: ensureContrast(mixColors(text, background, 0.12), grounds, BORDER_CONTRAST),
    controlBorder: ensureContrast(
      mixColors(text, background, 0.48),
      grounds,
      WCAG_NON_TEXT_CONTRAST,
    ),
    primary,
    primaryText: textOnColor(primary),
    link: ensureContrast(primary, grounds, WCAG_TEXT_CONTRAST),
    focusRing: ensureContrast(primary, grounds, WCAG_NON_TEXT_CONTRAST),
    danger: ensureContrast(defaults.danger, grounds, WCAG_TEXT_CONTRAST),
  };
};

/**
 * The `--calmlens-site-*` custom properties the widgets set for `theme` in `scheme`, which their
 * stylesheets read; the portal's preview sets the same ones.
 */
export const themeProperties = (
  theme: ThemeInput,
  scheme: ColorScheme,
  /** The theme's font; `null` keeps the page's. */
  font: ThemeFont | null = null,
): Record<string, string> => {
  const colors = resolveThemeColors(theme, scheme);
  return {
    "--calmlens-site-background": colors.background,
    "--calmlens-site-surface": colors.surface,
    "--calmlens-site-text": colors.text,
    "--calmlens-site-muted": colors.muted,
    "--calmlens-site-border": colors.border,
    "--calmlens-site-control-border": colors.controlBorder,
    "--calmlens-site-primary": colors.primary,
    "--calmlens-site-primary-text": colors.primaryText,
    "--calmlens-site-link": colors.link,
    "--calmlens-site-focus": colors.focusRing,
    "--calmlens-site-danger": colors.danger,
    "--calmlens-site-radius": `${theme.radius ?? DEFAULT_RADIUS}px`,
    ...(font ? { "--calmlens-site-font": font.stack } : {}),
  };
};

/** Every property `themeProperties` can set, to clear a theme. */
export const THEME_PROPERTY_NAMES = [
  "--calmlens-site-background",
  "--calmlens-site-surface",
  "--calmlens-site-text",
  "--calmlens-site-muted",
  "--calmlens-site-border",
  "--calmlens-site-control-border",
  "--calmlens-site-primary",
  "--calmlens-site-primary-text",
  "--calmlens-site-link",
  "--calmlens-site-focus",
  "--calmlens-site-danger",
  "--calmlens-site-radius",
  "--calmlens-site-font",
] as const;
