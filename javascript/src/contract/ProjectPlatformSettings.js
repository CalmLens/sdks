import "./esm-EXxDXn3p.js";
import { r as DEFAULT_DISCUSSION_SETTINGS } from "./Discussions-Dje65X6b.js";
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
