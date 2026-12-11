import "./esm-EXxDXn3p.js";
import "./DocMetaTypes-Cu9F_Rmr.js";
import "./HumanCheck-BC5uLzER.js";
import "./LazySchema-BKMpWIaF.js";
import "./Messages-CAx0COI8.js";
import "zod";
// packages/shared/src/SiteTheme.ts
const DEFAULT_SITE_THEME = {
	colorScheme: "auto",
	primary: null,
	background: null,
	surface: null,
	radius: null,
	fontFamily: null
};
const resolveSiteTheme = (update, base = DEFAULT_SITE_THEME) => ({
	...base,
	...update
});
export { resolveSiteTheme as n, DEFAULT_SITE_THEME as t };
