import { describe, expect, it } from "bun:test";
import {
  type ColorScheme,
  contrastRatio,
  ensureContrast,
  relativeLuminance,
  resolveThemeColors,
  type ThemeInput,
  textOnColor,
  themeProperties,
  themeSchemes,
  WCAG_NON_TEXT_CONTRAST,
  WCAG_TEXT_CONTRAST,
} from "../src/theme";

type Palette = ThemeInput["light"];

const theme = (
  overrides: Partial<Omit<ThemeInput, "light" | "dark">> & {
    light?: Partial<Palette>;
    dark?: Partial<Palette>;
  } = {},
): ThemeInput => ({
  colorScheme: "auto",
  radius: null,
  ...overrides,
  light: { primary: null, surface: null, ...overrides.light },
  dark: { primary: null, surface: null, ...overrides.dark },
});

/** The same colours in both palettes. */
const both = (palette: Partial<Palette>) => ({ light: palette, dark: palette });

const ratio = (first: string, second: string) => contrastRatio(first, second) ?? 0;

/** Themes a publisher might save, including colours that read badly together. */
const THEMES: [string, ThemeInput][] = [
  ["the defaults", theme()],
  [
    "a readable custom theme",
    theme({ light: { primary: "#0b5fff" }, dark: { primary: "#7aa7ff", surface: "#1d2433" } }),
  ],
  ["a saturated surface", theme(both({ surface: "#336699" }))],
  [
    "a dark surface in the light scheme",
    theme({ colorScheme: "light", light: { surface: "#0b1d3a" } }),
  ],
  [
    "a pale surface in the dark scheme",
    theme({ colorScheme: "dark", dark: { surface: "#f0f0f0" } }),
  ],
  ["a pale yellow primary", theme(both({ primary: "#ffee58" }))],
  ["a dark navy primary in dark", theme({ colorScheme: "dark", dark: { primary: "#0a1a40" } })],
  ["a mid-grey surface", theme(both({ surface: "#777777", primary: "#7a7a7a" }))],
  ["a dark surface on white", theme({ light: { surface: "#3a3a3a" } })],
  ["a surface close to the background", theme({ light: { surface: "#f4f4f4" } })],
];

const schemesOf = (input: ThemeInput): ColorScheme[] => themeSchemes(input);

describe("contrastRatio", () => {
  it("runs from 1 for the same colour to 21 for black on white, either way round", () => {
    expect(ratio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(ratio("#ffffff", "#000")).toBeCloseTo(21, 5);
    expect(ratio("#4a90e2", "#4a90e2")).toBe(1);
    expect(ratio("#4a90e2", "#ffffff")).toBe(ratio("#ffffff", "#4a90e2"));
  });

  it("is null for a colour that isn't hex", () => {
    expect(contrastRatio("red", "#ffffff")).toBeNull();
    expect(relativeLuminance("rgb(0 0 0)")).toBeNull();
  });
});

describe("textOnColor", () => {
  it("picks black or white, whichever has the higher contrast", () => {
    for (const background of ["#635bff", "#ffee58", "#777777", "#0a1a40", "#e5484d", "#12a26f"]) {
      const text = textOnColor(background);
      const other = text === "#000000" ? "#ffffff" : "#000000";
      expect(["#000000", "#ffffff"]).toContain(text);
      expect(ratio(text, background)).toBeGreaterThanOrEqual(ratio(other, background));
      expect(ratio(text, background)).toBeGreaterThanOrEqual(WCAG_TEXT_CONTRAST);
    }
  });
});

describe("ensureContrast", () => {
  it("keeps a colour that already reaches the ratio", () => {
    expect(ensureContrast("#333333", ["#ffffff"], WCAG_TEXT_CONTRAST)).toBe("#333333");
  });

  it("moves a colour that falls short only as far as the ratio needs", () => {
    const adjusted = ensureContrast("#999999", ["#ffffff"], WCAG_TEXT_CONTRAST);
    expect(ratio(adjusted, "#ffffff")).toBeGreaterThanOrEqual(WCAG_TEXT_CONTRAST);
    // Short of black: the publisher's colour is adjusted, not replaced.
    expect(ratio(adjusted, "#ffffff")).toBeLessThan(ratio("#000000", "#ffffff"));
  });

  it("reaches the ratio on every background it is given", () => {
    const adjusted = ensureContrast("#8080ff", ["#ffffff", "#e0e0f0"], WCAG_TEXT_CONTRAST);
    expect(ratio(adjusted, "#ffffff")).toBeGreaterThanOrEqual(WCAG_TEXT_CONTRAST);
    expect(ratio(adjusted, "#e0e0f0")).toBeGreaterThanOrEqual(WCAG_TEXT_CONTRAST);
  });
});

describe("resolveThemeColors", () => {
  for (const [name, input] of THEMES) {
    for (const scheme of schemesOf(input)) {
      it(`makes every pair readable for ${name} (${scheme})`, () => {
        const colors = resolveThemeColors(input, scheme);
        for (const ground of [colors.background, colors.surface]) {
          expect(ratio(colors.text, ground)).toBeGreaterThanOrEqual(WCAG_TEXT_CONTRAST);
          expect(ratio(colors.muted, ground)).toBeGreaterThanOrEqual(WCAG_TEXT_CONTRAST);
          expect(ratio(colors.link, ground)).toBeGreaterThanOrEqual(WCAG_TEXT_CONTRAST);
          expect(ratio(colors.danger, ground)).toBeGreaterThanOrEqual(WCAG_TEXT_CONTRAST);
          expect(ratio(colors.border, ground)).toBeGreaterThanOrEqual(1.22);
          expect(ratio(colors.focusRing, ground)).toBeGreaterThanOrEqual(WCAG_NON_TEXT_CONTRAST);
        }
        expect(ratio(colors.primaryText, colors.primary)).toBeGreaterThanOrEqual(
          WCAG_TEXT_CONTRAST,
        );
        expect(colors.primaryText).toBe(textOnColor(colors.primary));
      });
    }
  }

  it("draws each scheme with its own palette, as chosen where it reads well", () => {
    const input = theme({
      light: { surface: "#f4f4f5", primary: "#0b5fff" },
      dark: { surface: "#1e293b", primary: "#818cf8" },
    });
    expect(resolveThemeColors(input, "light")).toMatchObject({
      surface: "#f4f4f5",
      primary: "#0b5fff",
      link: "#0b5fff",
    });
    expect(resolveThemeColors(input, "dark")).toMatchObject({
      surface: "#1e293b",
      primary: "#818cf8",
      link: "#818cf8",
    });
  });

  it("keeps a primary colour that reads badly as a button background, with black or white on it", () => {
    const colors = resolveThemeColors(theme({ light: { primary: "#ffee58" } }), "light");
    expect(colors.primary).toBe("#ffee58");
    expect(colors.link).not.toBe("#ffee58");
  });

  it("gives body text a high contrast on each scheme's page background", () => {
    for (const scheme of ["light", "dark"] as const) {
      const colors = resolveThemeColors(theme(), scheme);
      expect(ratio(colors.text, colors.background)).toBeGreaterThanOrEqual(7);
    }
  });

  it("draws light text on the dark scheme's own background", () => {
    const colors = resolveThemeColors(theme(), "dark");
    expect(relativeLuminance(colors.text)!).toBeGreaterThan(relativeLuminance(colors.background)!);
  });

  it("keeps default light-mode borders subtle rather than dark", () => {
    const colors = resolveThemeColors(theme(), "light");
    expect(relativeLuminance(colors.border)!).toBeGreaterThan(0.7);
    expect(ratio(colors.border, colors.background)).toBeLessThan(1.5);
  });

  it("uses white in light mode and dark grey in dark mode as default surface colours", () => {
    expect(resolveThemeColors(theme(), "light").surface).toBe("#ffffff");
    expect(resolveThemeColors(theme(), "dark").surface).toBe("#1c1d21");
  });
});

describe("themeSchemes", () => {
  it("draws an auto theme in both schemes and a fixed one in its own", () => {
    expect(themeSchemes(theme())).toEqual(["light", "dark"]);
    expect(themeSchemes(theme({ colorScheme: "dark" }))).toEqual(["dark"]);
  });
});

describe("themeProperties", () => {
  it("sets readable colours, the radius and the font on the widget's properties", () => {
    const input = theme({
      colorScheme: "light",
      light: { surface: "#eef2ff", primary: "#ffee58" },
      radius: 4,
    });
    const stack = '"Lora", ui-serif, Georgia, serif';
    const properties = themeProperties(input, "light", { stack });
    const background = properties["--calmlens-theme-surface"]!;
    expect(background).toBe("#eef2ff");
    expect(ratio(properties["--calmlens-theme-text"]!, background)).toBeGreaterThanOrEqual(
      WCAG_TEXT_CONTRAST,
    );
    expect(ratio(properties["--calmlens-theme-muted"]!, background)).toBeGreaterThanOrEqual(
      WCAG_TEXT_CONTRAST,
    );
    expect(
      ratio(properties["--calmlens-theme-primary-text"]!, properties["--calmlens-theme-primary"]!),
    ).toBeGreaterThanOrEqual(WCAG_TEXT_CONTRAST);
    expect(properties["--calmlens-theme-radius"]).toBe("4px");
    expect(properties["--calmlens-theme-font"]).toBe(stack);
    expect(themeProperties(theme(), "light")).not.toHaveProperty("--calmlens-theme-font");
  });
});
