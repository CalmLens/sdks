import "./esm-EXxDXn3p.js";
// packages/shared/src/SiteTheme.ts
const DEFAULT_SITE_THEME_PALETTE = {
	primary: null,
	surface: null
};
const DEFAULT_SITE_THEME = {
	colorScheme: "auto",
	light: DEFAULT_SITE_THEME_PALETTE,
	dark: DEFAULT_SITE_THEME_PALETTE,
	radius: null,
	fontFamily: null
};
const resolveSiteTheme = (update, base = DEFAULT_SITE_THEME) => ({
	...base,
	...update
});
export { DEFAULT_SITE_THEME_PALETTE as n, resolveSiteTheme as r, DEFAULT_SITE_THEME as t };
