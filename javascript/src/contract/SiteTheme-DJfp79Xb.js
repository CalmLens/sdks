import "./esm-EXxDXn3p.js";
import "./Messages-CAx0COI8.js";
import "./DocMetaTypes-Cu9F_Rmr.js";
import "./HumanCheck-PyoL-fhQ.js";
import "./LazySchema-BKMpWIaF.js";
import "zod";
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
export { resolveSiteTheme as n, DEFAULT_SITE_THEME as t };
