import "./esm-EXxDXn3p.js";
import "./Messages-CAx0COI8.js";
import { f as DEFAULT_COMMENT_SETTINGS } from "./Comments-CIHyuKXn.js";
import "./DocMetaTypes-Cu9F_Rmr.js";
import "./HumanCheck-PyoL-fhQ.js";
import "./Ids-B63u-c4K.js";
import "./LazySchema-BKMpWIaF.js";
import "./SiteTheme-DJfp79Xb.js";
import "./ZodUtils-BjdH-qCm.js";
import "zod";
// packages/shared/src/ProjectPlatformSettings.ts
const PROJECT_ORIGINS_MAX = 20;
const resolveCommentSettings = (settings, base = DEFAULT_COMMENT_SETTINGS) => ({
	...base,
	...settings,
	signIn: {
		...base.signIn,
		...settings?.signIn
	}
});
export { PROJECT_ORIGINS_MAX, resolveCommentSettings };
