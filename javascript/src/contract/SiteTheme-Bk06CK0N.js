import { n as metaStore } from "./esm-EXxDXn3p.js";
import { t as docPropertyInfo } from "./DocMetaTypes-Cu9F_Rmr.js";
import { t as lazySchema } from "./LazySchema-BKMpWIaF.js";
import { t as msg } from "./Messages-CAx0COI8.js";
import * as zod from "zod";
// packages/shared/src/SiteTheme.ts
/**
* A site's theme: how what CalmLens shows on its pages looks, the comments widget and the uploader
* alike. Each value left `null` keeps the default. Text and border colours aren't set: the widgets
* work them out from these so they always read clearly.
*/
const HEX_COLOR = (description) => zod.string().trim().regex(/^#[0-9a-fA-F]{6}$/, msg("Use a colour such as #5b4cf5")).nullable().meta(metaStore([docPropertyInfo({
	description,
	example: "#5b4cf5"
})]));
const siteThemeObject = () => zod.object({
	colorScheme: zod.enum([
		"auto",
		"light",
		"dark"
	]).describe("Light, dark, or `auto` to follow the visitor's system setting"),
	primary: HEX_COLOR("Buttons, links and highlights"),
	background: HEX_COLOR("Behind the comments and the uploader"),
	surface: HEX_COLOR("Behind each comment, the comment box and the uploader's files"),
	radius: zod.number().int().min(0).max(24).nullable().describe("Corner radius, in pixels"),
	fontFamily: zod.string().trim().min(1).max(100).nullable().describe("A Google Fonts family name, such as `Lora`, which visitors' browsers load from Google Fonts; `null` uses the page's font and loads nothing")
}).strict();
const SITE_THEME_SCHEMA = /* @__PURE__ */ lazySchema(() => siteThemeObject().meta(metaStore([docPropertyInfo({
	description: "How the site's comments and uploaders look",
	namedType: "SiteTheme"
})])));
/** Theme values to change: anything left out stays as it is (or takes its default on a new site). */
const SITE_THEME_UPDATE_SCHEMA = /* @__PURE__ */ lazySchema(() => siteThemeObject().partial().meta(metaStore([docPropertyInfo({
	description: "Theme values to change; anything left out stays as it is",
	namedType: "SiteThemeUpdate"
})])));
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
/** The theme's font, ready to load; `null` uses the page's font. */
const SITE_THEME_FONT_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.object({
	family: zod.string(),
	/** The CSS `font-family`: the font, then system fonts of its kind while it loads. */
	stack: zod.string(),
	/** The Google Fonts stylesheet with its regular, bold and italic styles. */
	stylesheet: zod.string()
}).nullable());
/** What an uploader's browser components need to look like the site (`GET /v1/uploaders/:id/theme`). */
const UPLOADER_THEME_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.object({
	theme: SITE_THEME_SCHEMA,
	font: SITE_THEME_FONT_SCHEMA
}));
export { resolveSiteTheme as a, UPLOADER_THEME_SCHEMA as i, SITE_THEME_SCHEMA as n, SITE_THEME_UPDATE_SCHEMA as r, DEFAULT_SITE_THEME as t };
