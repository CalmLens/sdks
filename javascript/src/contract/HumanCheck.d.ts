/**
 * How a project checks that its visitors are people before they post a comment or start an upload:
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
declare const HUMAN_CHECK_MODES: readonly ["off", "invisible", "always"];
type HumanCheckMode = (typeof HUMAN_CHECK_MODES)[number];
/** The Turnstile actions the human check runs for, each accepted only where it was issued. */
declare const HUMAN_CHECK_ACTIONS: readonly ["discussion-sign-in", "discussion-post", "upload"];
type HumanCheckAction = (typeof HUMAN_CHECK_ACTIONS)[number];
/** The Turnstile appearance each mode uses on the CDN's human-check page. */
declare const HUMAN_CHECK_APPEARANCES: readonly ["interaction-only", "always"];
type HumanCheckAppearance = (typeof HUMAN_CHECK_APPEARANCES)[number];
export declare const humanCheckAppearance: (mode: Exclude<HumanCheckMode, "off">) => HumanCheckAppearance;
/** The header a request carries its human pass in. */
export declare const HUMAN_PASS_HEADER = "x-calmlens-human-pass";
/**
 * Returned (403) when the project checks visitors and the request carries no valid pass. Its details
 * are `{ mode, action }`: run the check for `action`, exchange the token for a pass and retry.
 */
export declare const HUMAN_CHECK_REQUIRED_ERROR_CODE = "human-check/required";
interface HumanCheckRequiredDetails {
  mode: Exclude<HumanCheckMode, "off">;
  action: HumanCheckAction;
  projectId?: string;
}
/** What exchanging a Turnstile token gives: the pass, and when it ends (ms since the epoch). */
interface HumanPass {
  pass: string;
  expiresAt: number;
}
export type { HumanCheckAction, HumanCheckAppearance, HumanCheckMode, HumanCheckRequiredDetails, HumanPass };