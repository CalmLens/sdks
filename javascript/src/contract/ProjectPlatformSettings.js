import "./esm-EXxDXn3p.js";
import "./DocMetaTypes-Cu9F_Rmr.js";
import "./HumanCheck-C3fOBX65.js";
import "./Ids-jdyfbVL0.js";
import "./LazySchema-BKMpWIaF.js";
import "./Messages-CAx0COI8.js";
import { r as DEFAULT_DISCUSSION_SETTINGS } from "./Discussions-dJhgSFU-.js";
import "./SiteTheme-C7ZDWYzd.js";
import "./ZodUtils-Dsv_RwV0.js";
import "zod";
// packages/shared/src/ProjectPlatformSettings.ts
const PROJECT_ORIGINS_MAX = 20;
const resolveDiscussionSettings = (settings, base = DEFAULT_DISCUSSION_SETTINGS) => ({
	...base,
	...settings,
	signIn: {
		...base.signIn,
		...settings?.signIn
	}
});
export { PROJECT_ORIGINS_MAX, resolveDiscussionSettings };
