import { localeCode, localeDirection } from "./Locale";
import type { WidgetLook } from "./MountedWidget";
import type { SiteTheme } from "./SiteTheme";
import { themeProperties } from "./ThemeColors";

/**
 * What a theme puts on a widget's element, for the server. It can't see the page around the widget
 * or the visitor's setting, so an `auto` theme has both schemes' colours, and the page's
 * `color-scheme` picks one until the browser runs the widget.
 */
export const serverTheme = ({
  theme,
  font,
}: Pick<WidgetLook, "theme" | "font">): {
  "data-cl-scheme"?: SiteTheme["colorScheme"];
  style?: Record<string, string>;
} => {
  if (!theme) return {};
  const { colorScheme } = theme;
  const properties = (scheme: "light" | "dark") => themeProperties(theme, scheme, font ?? null);
  const style = properties(colorScheme === "dark" ? "dark" : "light");
  if (colorScheme === "auto") {
    for (const [name, dark] of Object.entries(properties("dark"))) {
      if (style[name] !== dark) style[name] = `light-dark(${style[name]}, ${dark})`;
    }
  }
  return { "data-cl-scheme": colorScheme, style };
};

/** A style object as an attribute's text. */
export const styleText = (style: Record<string, string> | undefined): string | undefined =>
  style &&
  Object.entries(style)
    .map(([name, value]) => `${name}:${value}`)
    .join(";");

/** The attributes a widget sets on its own element, for `renderWidget` to put on the server's. */
export const serverRoot = (
  kind: string,
  look: Pick<WidgetLook, "theme" | "font" | "classNames" | "locale"> = {},
): Record<string, string | undefined> => {
  const { style, ...scheme } = serverTheme(look);
  const rootClass = look.classNames?.root?.trim();
  const lang = localeCode(look.locale);
  const dir = localeDirection(look.locale);
  return {
    "data-cl-widget": kind,
    ...scheme,
    style: styleText(style),
    ...(rootClass ? { class: rootClass } : {}),
    ...(lang ? { lang } : {}),
    ...(dir ? { dir } : {}),
  };
};
