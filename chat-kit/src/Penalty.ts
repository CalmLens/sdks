import type { Verdict } from "./Moderator.ts";

/**
 * How long to mute or time out the author of a removed message, for integrations that can:
 * - a message CalmLens's decision removed: `durationMs` from now;
 * - an author CalmLens has suspended: until their suspension ends;
 * - a banned author: `permanent`.
 * `null` when there's no penalty: muting is off (`durationMs` 0), the message stays, or it was
 * removed only because CalmLens couldn't check it, which isn't the author's doing.
 */
export const penaltyUntil = (
  verdict: Verdict,
  durationMs: number,
  now = Date.now(),
): number | "permanent" | null => {
  if (durationMs <= 0 || verdict.action !== "remove") return null;
  if (verdict.reason === "decision") return now + durationMs;
  if (verdict.reason !== "author" || !verdict.author) return null;
  if (verdict.author.status === "banned") return "permanent";
  return verdict.author.statusUntil ?? now + durationMs;
};
