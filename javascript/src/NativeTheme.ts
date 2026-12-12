import { useMemo } from "react";
import { useColorScheme } from "react-native";
import { type CalmLensTheme, resolveTheme } from "./ui/Theme";
import { resolveThemeColors, type ThemeInput } from "./ui/ThemeColors";

export function useNativeTheme(
  site: ThemeInput | null | undefined,
  overrides?: Partial<CalmLensTheme>,
) {
  const device = useColorScheme();
  return useMemo(() => {
    if (!site) return resolveTheme(overrides);
    const scheme =
      site.colorScheme === "auto" ? (device === "dark" ? "dark" : "light") : site.colorScheme;
    const { primary, primaryText, background, surface, text, muted, border, danger } =
      resolveThemeColors(site, scheme);
    return resolveTheme({
      accent: primary,
      accentText: primaryText,
      background,
      surface,
      text,
      muted,
      border,
      danger,
      ...(site.radius != null ? { radius: site.radius } : {}),
      ...overrides,
    });
  }, [site, device, overrides]);
}
