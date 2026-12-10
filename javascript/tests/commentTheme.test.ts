import { describe, expect, it } from "bun:test";
import {
  type CommentColorScheme,
  type CommentThemeInput,
  commentThemeProperties,
  commentThemeSchemes,
  contrastRatio,
  ensureContrast,
  relativeLuminance,
  resolveCommentThemeColors,
  textOnColor,
  WCAG_NON_TEXT_CONTRAST,
  WCAG_TEXT_CONTRAST,
} from "../src/comment-theme";

const theme = (overrides: Partial<CommentThemeInput> = {}): CommentThemeInput => ({
  colorScheme: "auto",
  primary: null,
  background: null,
  surface: null,
  radius: null,
  fontFamily: null,
  ...overrides,
});

const ratio = (first: string, second: string) => contrastRatio(first, second) ?? 0;

/** Themes a publisher might save, including colours that read badly together. */
const THEMES: [string, CommentThemeInput][] = [
  ["the defaults", theme()],
  ["a readable custom theme", theme({ primary: "#0b5fff", background: "#fafafa" })],
  ["a saturated background", theme({ background: "#336699" })],
  ["a dark background in the light scheme", theme({ colorScheme: "light", background: "#0b1d3a" })],
  ["a pale background in the dark scheme", theme({ colorScheme: "dark", background: "#f0f0f0" })],
  ["a pale yellow primary", theme({ primary: "#ffee58" })],
  ["a dark navy primary in dark", theme({ colorScheme: "dark", primary: "#0a1a40" })],
  ["a mid-grey background", theme({ background: "#777777", primary: "#7a7a7a" })],
  ["a dark surface on white", theme({ background: "#ffffff", surface: "#3a3a3a" })],
  ["a surface close to the background", theme({ background: "#ffffff", surface: "#f4f4f4" })],
];

const schemesOf = (input: CommentThemeInput): CommentColorScheme[] => commentThemeSchemes(input);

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

describe("resolveCommentThemeColors", () => {
  for (const [name, input] of THEMES) {
    for (const scheme of schemesOf(input)) {
      it(`makes every pair readable for ${name} (${scheme})`, () => {
        const colors = resolveCommentThemeColors(input, scheme);
        for (const ground of [colors.background, colors.surface]) {
          expect(ratio(colors.text, ground)).toBeGreaterThanOrEqual(WCAG_TEXT_CONTRAST);
          expect(ratio(colors.muted, ground)).toBeGreaterThanOrEqual(WCAG_TEXT_CONTRAST);
          expect(ratio(colors.link, ground)).toBeGreaterThanOrEqual(WCAG_TEXT_CONTRAST);
          expect(ratio(colors.danger, ground)).toBeGreaterThanOrEqual(WCAG_TEXT_CONTRAST);
          expect(ratio(colors.border, ground)).toBeGreaterThanOrEqual(WCAG_NON_TEXT_CONTRAST);
          expect(ratio(colors.focusRing, ground)).toBeGreaterThanOrEqual(WCAG_NON_TEXT_CONTRAST);
        }
        expect(ratio(colors.primaryText, colors.primary)).toBeGreaterThanOrEqual(
          WCAG_TEXT_CONTRAST,
        );
        expect(colors.primaryText).toBe(textOnColor(colors.primary));
      });
    }
  }

  it("keeps the publisher's colours where they already read well", () => {
    const input = theme({
      colorScheme: "light",
      background: "#fafafa",
      surface: "#ffffff",
      primary: "#0b5fff",
    });
    const colors = resolveCommentThemeColors(input, "light");
    expect(colors).toMatchObject({
      background: "#fafafa",
      surface: "#ffffff",
      primary: "#0b5fff",
      link: "#0b5fff",
    });
  });

  it("keeps a primary colour that reads badly as a button background, with black or white on it", () => {
    const colors = resolveCommentThemeColors(theme({ primary: "#ffee58" }), "light");
    expect(colors.primary).toBe("#ffee58");
    expect(colors.link).not.toBe("#ffee58");
  });

  it("gives body text a high contrast wherever the background allows it", () => {
    for (const [background, scheme] of [
      ["#ffffff", "light"],
      ["#0b1d3a", "light"],
      ["#f0f0f0", "dark"],
      ["#2b2b2b", "light"],
    ] as const) {
      const colors = resolveCommentThemeColors(theme({ background }), scheme);
      expect(ratio(colors.text, background)).toBeGreaterThanOrEqual(7);
    }
  });

  it("draws light text on the dark scheme's own background", () => {
    const colors = resolveCommentThemeColors(theme(), "dark");
    expect(relativeLuminance(colors.text)!).toBeGreaterThan(relativeLuminance(colors.background)!);
  });
});

describe("commentThemeSchemes", () => {
  it("draws an auto theme in both schemes and a fixed one in its own", () => {
    expect(commentThemeSchemes(theme())).toEqual(["light", "dark"]);
    expect(commentThemeSchemes(theme({ colorScheme: "dark" }))).toEqual(["dark"]);
  });
});

describe("commentThemeProperties", () => {
  it("sets readable colours, the radius and the font on the widget's properties", () => {
    const input = theme({
      background: "#0b1d3a",
      primary: "#ffee58",
      radius: 4,
      fontFamily: "Georgia, serif",
    });
    const properties = commentThemeProperties(input, "light");
    const background = properties["--calmlens-site-background"]!;
    expect(background).toBe("#0b1d3a");
    expect(ratio(properties["--calmlens-site-text"]!, background)).toBeGreaterThanOrEqual(
      WCAG_TEXT_CONTRAST,
    );
    expect(ratio(properties["--calmlens-site-muted"]!, background)).toBeGreaterThanOrEqual(
      WCAG_TEXT_CONTRAST,
    );
    expect(
      ratio(properties["--calmlens-site-primary-text"]!, properties["--calmlens-site-primary"]!),
    ).toBeGreaterThanOrEqual(WCAG_TEXT_CONTRAST);
    expect(properties["--calmlens-site-radius"]).toBe("4px");
    expect(properties["--calmlens-site-font"]).toBe("Georgia, serif");
    expect(commentThemeProperties(theme(), "light")).not.toHaveProperty("--calmlens-site-font");
  });
});
