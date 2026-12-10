import { n as metaStore } from "./esm-EXxDXn3p.js";
import { t as docPropertyInfo } from "./DocMetaTypes-Cu9F_Rmr.js";
import { n as idField, o as primaryIdField } from "./Ids-RyCMfowI.js";
import { t as lazySchema } from "./LazySchema-BKMpWIaF.js";
import { t as msg } from "./Messages-CAx0COI8.js";
import { n as SITE_THEME_SCHEMA, r as SITE_THEME_UPDATE_SCHEMA } from "./SiteTheme-Bk06CK0N.js";
import { f as COMMENT_SETTINGS_SCHEMA, p as COMMENT_SETTINGS_UPDATE_SCHEMA, x as DEFAULT_COMMENT_SETTINGS } from "./Comments-D1oojPys.js";
import { t as HUMAN_CHECK_MODE_SCHEMA } from "./HumanCheck-y4Lm-ySn.js";
import { i as updatedAtField, r as saneStringField, t as createdAtField } from "./ZodUtils-iPuRE4Kh.js";
import * as zod from "zod";
// packages/shared/src/Site.ts
/**
* Sites: the websites and apps a project serves directly to their visitors, each with the origins
* its pages load from. A site is the hub for what its visitors put in: its uploaders and comments
* (`comments` holds their settings, and `theme` how both look), and the assets and authors they
* create. Requests from a site's visitors are accepted only from its origins.
*/
const SITES_MAX_PER_PROJECT = 50;
const SITE_ORIGINS_MAX = 20;
/** An origin a site's pages load from: scheme, host and optional port, such as `https://example.com`. */
const SITE_ORIGIN_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.string().trim().toLowerCase().max(253).regex(/^https?:\/\/[a-z0-9.-]+(:\d{1,5})?$/, msg("Use an origin such as https://example.com, without a path")).meta(metaStore([docPropertyInfo({
	description: "An origin: scheme, host and optional port",
	example: "https://dailybugle.example"
})])));
const SITE_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.object({
	id: primaryIdField("site").describe("Unique site ID"),
	projectId: idField("proj").describe("ID of the project that owns the site"),
	name: saneStringField({
		type: "medium",
		minWidth: 1
	}).meta(metaStore([docPropertyInfo({
		description: "Display name",
		example: "Daily Bugle"
	})])),
	origins: zod.array(SITE_ORIGIN_SCHEMA).max(20).describe("Origins the site's pages load from, such as `https://example.com`. Requests from visitors are accepted only from these."),
	defaultFolderId: idField("fldr").nullish().describe("Folder that new uploads from the site's visitors go into, through its uploaders and comments, unless an uploader names its own folder. `null` puts them in the project's root."),
	humanCheck: HUMAN_CHECK_MODE_SCHEMA.describe("How the site checks visitors are people before they post a comment or start an upload through one of its uploaders: `off`, `invisible` (runs in the background and asks for a click only when needed) or `always`. Server uploads with an API key are never checked."),
	avatarUploaderId: idField("upl").nullable().describe("The uploader commenters' profile pictures go through, created with the site: token access, images up to 5 MB, public, content kept. Change its settings like any uploader's."),
	comments: COMMENT_SETTINGS_SCHEMA,
	theme: SITE_THEME_SCHEMA,
	createdAt: createdAtField().describe("When the site was created, in milliseconds since the Unix epoch"),
	updatedAt: updatedAtField().describe("When the site was last updated, in milliseconds since the Unix epoch"),
	revision: zod.number().int().describe("Changes with every update; send it back with an update to avoid overwriting another")
}).meta(metaStore([docPropertyInfo({
	description: "A website or app the project serves to its visitors",
	namedType: "Site"
})])));
const SITE_CREATE_BODY_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.object({
	name: SITE_SCHEMA.shape.name,
	origins: SITE_SCHEMA.shape.origins,
	defaultFolderId: SITE_SCHEMA.shape.defaultFolderId,
	humanCheck: HUMAN_CHECK_MODE_SCHEMA.optional().describe("How the site checks visitors are people before they comment or upload; `invisible` when left out"),
	comments: COMMENT_SETTINGS_UPDATE_SCHEMA.optional().describe("Comments settings; anything left out takes its default"),
	theme: SITE_THEME_UPDATE_SCHEMA.optional().describe("How the site's comments and uploaders look; anything left out takes its default")
}).strict());
const SITE_UPDATE_BODY_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.object({
	name: SITE_SCHEMA.shape.name.optional(),
	origins: SITE_SCHEMA.shape.origins.optional(),
	defaultFolderId: SITE_SCHEMA.shape.defaultFolderId,
	humanCheck: HUMAN_CHECK_MODE_SCHEMA.optional().describe("How the site checks visitors are people before they comment or upload"),
	comments: COMMENT_SETTINGS_UPDATE_SCHEMA.optional().describe("Comments settings to change; anything left out stays as it is"),
	theme: SITE_THEME_UPDATE_SCHEMA.optional().describe("Theme values to change; anything left out stays as it is"),
	revision: zod.number().int().optional().describe("The site's `revision` you last read; the update is refused with `site/changed` if it has changed since")
}).strict());
const resolveCommentSettings = (settings, base = DEFAULT_COMMENT_SETTINGS) => ({
	...base,
	...settings,
	signIn: {
		...base.signIn,
		...settings?.signIn
	}
});
export { SITE_UPDATE_BODY_SCHEMA as a, SITE_SCHEMA as i, SITE_CREATE_BODY_SCHEMA as n, resolveCommentSettings as o, SITE_ORIGINS_MAX as r, SITES_MAX_PER_PROJECT as t };
