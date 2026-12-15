import { describe, expect, it } from "bun:test";
import { flattenStyle, nextMeasuredHeight, resolveAutoSizeStyle } from "../src/autoSize";

describe("React Native vertical auto-sizing", () => {
  it("preserves caller style before measurement and applies measured height without minHeight", () => {
    const baseStyle = { width: "100%" as const };

    expect(resolveAutoSizeStyle(baseStyle, undefined)).toEqual({
      resolvedStyle: baseStyle,
      autoSize: true,
    });
    expect(resolveAutoSizeStyle(baseStyle, 0)).toEqual({
      resolvedStyle: baseStyle,
      autoSize: true,
    });
    expect(resolveAutoSizeStyle(baseStyle, Number.NaN)).toEqual({
      resolvedStyle: baseStyle,
      autoSize: true,
    });

    const initial = resolveAutoSizeStyle(baseStyle, 32);
    expect(initial.autoSize).toBe(true);
    expect(flattenStyle(initial.resolvedStyle)).toEqual({ width: "100%", height: 32 });

    const grown = resolveAutoSizeStyle(baseStyle, 468);
    expect(grown.autoSize).toBe(true);
    expect(flattenStyle(grown.resolvedStyle)).toEqual({ width: "100%", height: 468 });
  });

  it("clamps below minHeight and expands past minHeight as async content grows", () => {
    const style = [{ width: "100%" as const }, false as const, { minHeight: 340 }];

    const loading = resolveAutoSizeStyle(style, 32);
    expect(loading.autoSize).toBe(true);
    expect(flattenStyle(loading.resolvedStyle)).toEqual({
      width: "100%",
      minHeight: 340,
      height: 340,
    });

    const populated = resolveAutoSizeStyle(style, 420);
    expect(populated.autoSize).toBe(true);
    expect(flattenStyle(populated.resolvedStyle)).toEqual({
      width: "100%",
      minHeight: 340,
      height: 420,
    });

    const expanded = resolveAutoSizeStyle(style, 615);
    expect(expanded.autoSize).toBe(true);
    expect(flattenStyle(expanded.resolvedStyle)).toEqual({
      width: "100%",
      minHeight: 340,
      height: 615,
    });
  });

  it("respects explicit height and disables native auto-size overrides", () => {
    const explicit = [{ minHeight: 100 }, { height: 240 }];
    expect(resolveAutoSizeStyle(explicit, 520)).toEqual({
      resolvedStyle: explicit,
      autoSize: false,
    });

    const zeroExplicit = { height: 0 };
    expect(resolveAutoSizeStyle(zeroExplicit, 180)).toEqual({
      resolvedStyle: zeroExplicit,
      autoSize: false,
    });
  });

  it("tracks growth/shrink updates while ignoring invalid values and sub-half-point jitter", () => {
    let height: number | undefined;
    height = nextMeasuredHeight(height, 0);
    expect(height).toBeUndefined();

    height = nextMeasuredHeight(height, -12);
    expect(height).toBeUndefined();

    height = nextMeasuredHeight(height, Number.POSITIVE_INFINITY);
    expect(height).toBeUndefined();

    height = nextMeasuredHeight(height, "120");
    expect(height).toBeUndefined();

    height = nextMeasuredHeight(height, 32);
    expect(height).toBe(32);

    // Sub-half-point rounding jitter does not churn state.
    height = nextMeasuredHeight(height, 32.4);
    expect(height).toBe(32);

    // Async comment thread population grows the container.
    height = nextMeasuredHeight(height, 420);
    expect(height).toBe(420);

    // Deleting or collapsing content shrinks it cleanly.
    height = nextMeasuredHeight(height, 280);
    expect(height).toBe(280);
  });
});
