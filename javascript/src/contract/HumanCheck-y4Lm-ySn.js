import { n as metaStore } from "./esm-EXxDXn3p.js";
import { t as docPropertyInfo } from "./DocMetaTypes-Cu9F_Rmr.js";
import { t as lazySchema } from "./LazySchema-BKMpWIaF.js";
import * as zod from "zod";
// packages/shared/src/Turnstile.ts
/**
* The forms anyone can submit without signing in, each checked with Cloudflare Turnstile. The
* widget sends its action with the token, and the backend rejects a token issued for another form.
*/
const TURNSTILE_ACTIONS = {
	waitlist: "waitlist",
	signInCode: "sign-in-code",
	supportTicket: "support-ticket",
	emailSignIn: "email-sign-in",
	moderationDemo: "moderation-demo",
	commentSignIn: "comment-sign-in",
	/** A site's human check before a comment is posted (HumanCheck.ts). */
	commentPost: "comment-post",
	/** A site's human check before a browser upload through an uploader starts (HumanCheck.ts). */
	upload: "upload",
	commentsDemo: "comments-demo"
};
// packages/shared/src/HumanCheck.ts
/**
* How a site checks that its visitors are people before they post a comment or start an upload:
*
* - `off`: no check.
* - `invisible`: the check runs in the background and asks for a click only when Cloudflare
*   Turnstile can't tell. The default.
* - `always`: visitors always see the check.
*
* The check runs on CalmLens's CDN (`/v1/embed/human-check`), never on the site's own domain, and
* one pass covers a visitor for `HUMAN_PASS_TTL_MS`. Server uploads with an API key are never
* checked.
*/
const HUMAN_CHECK_MODES = [
	"off",
	"invisible",
	"always"
];
const HUMAN_CHECK_MODE_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.enum(HUMAN_CHECK_MODES).meta(metaStore([docPropertyInfo({
	description: "How the site checks visitors are people before they comment or upload: `off`, `invisible` (asks for a click only when needed) or `always`",
	example: "invisible"
})])));
TURNSTILE_ACTIONS.commentSignIn, TURNSTILE_ACTIONS.commentPost, TURNSTILE_ACTIONS.upload;
const humanCheckAppearance = (mode) => mode === "always" ? "always" : "interaction-only";
/** The header a request carries its human pass in. */
const HUMAN_PASS_HEADER = "x-calmlens-human-pass";
/**
* Returned (403) when the site checks visitors and the request carries no valid pass. Its details
* are `{ mode, action }`: run the check for `action`, exchange the token for a pass and retry.
*/
const HUMAN_CHECK_REQUIRED_ERROR_CODE = "human-check/required";
export { humanCheckAppearance as i, HUMAN_CHECK_REQUIRED_ERROR_CODE as n, HUMAN_PASS_HEADER as r, HUMAN_CHECK_MODE_SCHEMA as t };
