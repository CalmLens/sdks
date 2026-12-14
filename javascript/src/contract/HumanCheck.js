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
	discussionSignIn: "discussion-sign-in",
	/** A project's human check before a discussion post is created (HumanCheck.ts). */
	discussionPost: "discussion-post",
	/** A project's human check before a browser upload through an uploader starts (HumanCheck.ts). */
	upload: "upload",
	commentsDemo: "comments-demo"
};
TURNSTILE_ACTIONS.discussionSignIn, TURNSTILE_ACTIONS.discussionPost, TURNSTILE_ACTIONS.upload;
TURNSTILE_ACTIONS.upload, TURNSTILE_ACTIONS.discussionPost;
const humanCheckAppearance = (mode) => mode === "always" ? "always" : "interaction-only";
/** The header a request carries its human pass in. */
const HUMAN_PASS_HEADER = "x-calmlens-human-pass";
/**
* Returned (403) when the project checks visitors and the request carries no valid pass. Its details
* are `{ mode, action }`: run the check for `action`, exchange the token for a pass and retry.
*/
const HUMAN_CHECK_REQUIRED_ERROR_CODE = "human-check/required";
export { HUMAN_CHECK_REQUIRED_ERROR_CODE, HUMAN_PASS_HEADER, humanCheckAppearance };
