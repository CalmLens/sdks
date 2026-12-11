import "./esm-EXxDXn3p.js";
import "./DocMetaTypes-Cu9F_Rmr.js";
import "./HumanCheck-BC5uLzER.js";
import "./Ids-DoIzlNM3.js";
import "./LazySchema-BKMpWIaF.js";
import "./Messages-CAx0COI8.js";
import "./SiteTheme-BXbdrjLF.js";
import { u as DEFAULT_COMMENT_SETTINGS } from "./Comments-ovFM1Vxy.js";
import "./ZodUtils-DdEMz_Cc.js";
import "zod";
// packages/shared/src/Site.ts
/**
* Sites: the websites and apps a project serves directly to their visitors, each with the origins
* its pages load from. A site is the hub for what its visitors put in: its uploaders and comments
* (`comments` holds their settings, and `theme` how both look), and the assets and authors they
* create. Requests from a site's visitors are accepted only from its origins.
*/
const SITES_MAX_PER_PROJECT = 50;
const SITE_ORIGINS_MAX = 20;
const resolveCommentSettings = (settings, base = DEFAULT_COMMENT_SETTINGS) => ({
	...base,
	...settings,
	signIn: {
		...base.signIn,
		...settings?.signIn
	}
});
export { SITES_MAX_PER_PROJECT, SITE_ORIGINS_MAX, resolveCommentSettings };
