import "./Ids-C0jz1Sd1.js";
import "./DocMetaTypes-B-h4mZpp.js";
import "./LazySchema-BKMpWIaF.js";
import "./Messages-CAx0COI8.js";
import { l as DEFAULT_COMMENT_SETTINGS } from "./Comments-ql8KAG6x.js";
import "./ZodUtils-CEnJyeyy.js";
import "zod";
// packages/shared/src/Site.ts
/**
* Sites: the websites and apps a project serves directly to their visitors, each with the origins
* its pages load from. A site is a general project resource; CalmLens Comments is the first feature
* that uses it (`comments` holds its settings), and requests from a site's visitors are accepted
* only from its origins.
*/
const SITES_MAX_PER_PROJECT = 50;
const SITE_ORIGINS_MAX = 20;
const resolveCommentSettings = (settings, base = DEFAULT_COMMENT_SETTINGS) => ({
	...base,
	...settings,
	signIn: {
		...base.signIn,
		...settings?.signIn
	},
	theme: {
		...base.theme,
		...settings?.theme
	}
});
export { SITES_MAX_PER_PROJECT, SITE_ORIGINS_MAX, resolveCommentSettings };
