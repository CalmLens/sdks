import type { StyleProp, ViewStyle } from "react-native";

export type AutoSizeResolution = {
  resolvedStyle: StyleProp<ViewStyle>;
  autoSize: boolean;
};

/** Flattens a nested React Native `StyleProp<ViewStyle>` into a single style object. */
export function flattenStyle(
  style: StyleProp<ViewStyle> | readonly unknown[],
): ViewStyle | undefined {
  if (!style) return undefined;
  if (!Array.isArray(style)) return typeof style === "object" ? (style as ViewStyle) : undefined;
  const merged: ViewStyle = {};
  let hasKeys = false;
  for (const item of style) {
    const flat = flattenStyle(item as StyleProp<ViewStyle> | readonly unknown[]);
    if (!flat) continue;
    Object.assign(merged, flat);
    hasKeys = true;
  }
  return hasKeys ? merged : undefined;
}

/**
 * Resolves the container style from a measured native height, preserving explicit `height`
 * and ensuring numeric `minHeight` never clamps below or overrides larger measured heights.
 */
export function resolveAutoSizeStyle(
  style: StyleProp<ViewStyle>,
  measuredHeight: number | undefined,
  flatten: (input: StyleProp<ViewStyle>) => ViewStyle | undefined = flattenStyle,
): AutoSizeResolution {
  const flat = flatten(style);
  const hasExplicitHeight = flat?.height !== undefined;
  if (
    hasExplicitHeight ||
    measuredHeight === undefined ||
    !Number.isFinite(measuredHeight) ||
    measuredHeight <= 0
  ) {
    return { resolvedStyle: style, autoSize: !hasExplicitHeight };
  }
  const minHeight =
    typeof flat?.minHeight === "number" && Number.isFinite(flat.minHeight)
      ? flat.minHeight
      : undefined;
  const height = minHeight !== undefined ? Math.max(measuredHeight, minHeight) : measuredHeight;
  return {
    resolvedStyle: [style, { height }] as StyleProp<ViewStyle>,
    autoSize: true,
  };
}

/** Filters invalid, non-positive, and sub-half-point jitter height updates. */
export function nextMeasuredHeight(
  prev: number | undefined,
  rawNext: unknown,
): number | undefined {
  if (typeof rawNext !== "number" || !Number.isFinite(rawNext) || rawNext <= 0) {
    return prev;
  }
  if (prev !== undefined && Math.abs(prev - rawNext) <= 0.5) {
    return prev;
  }
  return rawNext;
}
