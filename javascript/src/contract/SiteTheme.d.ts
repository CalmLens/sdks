import * as zod from "zod";
declare const SITE_THEME_SCHEMA: zod.ZodObject<{
  colorScheme: zod.ZodEnum<{
    auto: "auto";
    dark: "dark";
    light: "light";
  }>;
  light: zod.ZodObject<{
    primary: zod.ZodNullable<zod.ZodString>;
    surface: zod.ZodNullable<zod.ZodString>;
  }, zod.core.$strict>;
  dark: zod.ZodObject<{
    primary: zod.ZodNullable<zod.ZodString>;
    surface: zod.ZodNullable<zod.ZodString>;
  }, zod.core.$strict>;
  radius: zod.ZodNullable<zod.ZodNumber>;
  fontFamily: zod.ZodNullable<zod.ZodString>;
}, zod.core.$strict>;
type SiteTheme = zod.infer<typeof SITE_THEME_SCHEMA>;
/** Theme values to change: anything left out stays as it is; a palette given replaces that palette. */
declare const SITE_THEME_UPDATE_SCHEMA: zod.ZodObject<{
  colorScheme: zod.ZodOptional<zod.ZodEnum<{
    auto: "auto";
    dark: "dark";
    light: "light";
  }>>;
  light: zod.ZodOptional<zod.ZodObject<{
    primary: zod.ZodNullable<zod.ZodString>;
    surface: zod.ZodNullable<zod.ZodString>;
  }, zod.core.$strict>>;
  dark: zod.ZodOptional<zod.ZodObject<{
    primary: zod.ZodNullable<zod.ZodString>;
    surface: zod.ZodNullable<zod.ZodString>;
  }, zod.core.$strict>>;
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
/**
 * What browser components need to look like the project and start its human check early
 * (`GET /v1/projects/:projectId/theme`): `humanCheck` is `off` when uploads need no check.
 */
declare const PROJECT_THEME_SCHEMA: zod.ZodObject<{
  projectId: zod.ZodOptional<zod.ZodString>;
  theme: zod.ZodObject<{
    colorScheme: zod.ZodEnum<{
      auto: "auto";
      dark: "dark";
      light: "light";
    }>;
    light: zod.ZodObject<{
      primary: zod.ZodNullable<zod.ZodString>;
      surface: zod.ZodNullable<zod.ZodString>;
    }, zod.core.$strict>;
    dark: zod.ZodObject<{
      primary: zod.ZodNullable<zod.ZodString>;
      surface: zod.ZodNullable<zod.ZodString>;
    }, zod.core.$strict>;
    radius: zod.ZodNullable<zod.ZodNumber>;
    fontFamily: zod.ZodNullable<zod.ZodString>;
  }, zod.core.$strict>;
  font: zod.ZodNullable<zod.ZodObject<{
    family: zod.ZodString;
    stack: zod.ZodString;
    stylesheet: zod.ZodString;
  }, zod.core.$strip>>;
  humanCheck: zod.ZodEnum<{
    always: "always";
    invisible: "invisible";
    off: "off";
  }>;
}, zod.core.$strip>;
type ProjectTheme = zod.infer<typeof PROJECT_THEME_SCHEMA>;
export type { ProjectTheme, SiteTheme, SiteThemeFont };