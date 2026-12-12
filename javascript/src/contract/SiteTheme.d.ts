import * as zod from "zod";
declare const SITE_THEME_SCHEMA: zod.ZodObject<{
  colorScheme: zod.ZodEnum<{
    auto: "auto";
    dark: "dark";
    light: "light";
  }>;
  primary: zod.ZodNullable<zod.ZodString>;
  background: zod.ZodNullable<zod.ZodString>;
  surface: zod.ZodNullable<zod.ZodString>;
  radius: zod.ZodNullable<zod.ZodNumber>;
  fontFamily: zod.ZodNullable<zod.ZodString>;
}, zod.core.$strict>;
type SiteTheme = zod.infer<typeof SITE_THEME_SCHEMA>;
/** Theme values to change: anything left out stays as it is (or takes its default on a new project). */
declare const SITE_THEME_UPDATE_SCHEMA: zod.ZodObject<{
  colorScheme: zod.ZodOptional<zod.ZodEnum<{
    auto: "auto";
    dark: "dark";
    light: "light";
  }>>;
  primary: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  background: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  surface: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  radius: zod.ZodOptional<zod.ZodNullable<zod.ZodNumber>>;
  fontFamily: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
}, zod.core.$strict>;
type SiteThemeUpdate = zod.infer<typeof SITE_THEME_UPDATE_SCHEMA>;
export declare const DEFAULT_SITE_THEME: SiteTheme;
export declare const resolveSiteTheme: (update: SiteThemeUpdate | undefined, base?: SiteTheme) => SiteTheme;
/** The theme's font, ready to load; `null` uses the page's font. */
declare const SITE_THEME_FONT_SCHEMA: zod.ZodNullable<zod.ZodObject<{
  family: zod.ZodString;
  stack: zod.ZodString;
  stylesheet: zod.ZodString;
}, zod.core.$strip>>;
type SiteThemeFont = zod.infer<typeof SITE_THEME_FONT_SCHEMA>;
export type { SiteTheme, SiteThemeFont };