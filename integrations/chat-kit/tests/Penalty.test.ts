import { describe, expect, test } from "bun:test";
import { penaltyUntil, type Verdict } from "../src/index.ts";

const verdict = (overrides: Partial<Verdict>): Verdict => ({
  action: "remove",
  reason: "decision",
  decision: "blocked",
  pendingReview: false,
  author: null,
  assetIds: ["asset_1"],
  ...overrides,
});

describe("penaltyUntil", () => {
  const now = 1_000_000;

  test("mutes for the duration after a removal CalmLens decided", () => {
    expect(penaltyUntil(verdict({}), 60_000, now)).toBe(now + 60_000);
  });

  test("mutes a suspended author until their suspension ends, and a banned one permanently", () => {
    const suspended = verdict({
      reason: "author",
      decision: "allowed",
      author: { status: "suspended", statusUntil: now + 5_000 },
    });
    const banned = verdict({
      reason: "author",
      decision: "allowed",
      author: { status: "banned", statusUntil: null },
    });
    expect(penaltyUntil(suspended, 60_000, now)).toBe(now + 5_000);
    expect(penaltyUntil(banned, 60_000, now)).toBe("permanent");
  });

  test("doesn't mute when muting is off, the message stays or the check failed", () => {
    expect(penaltyUntil(verdict({}), 0, now)).toBeNull();
    expect(
      penaltyUntil(verdict({ action: "deliver", decision: "allowed" }), 60_000, now),
    ).toBeNull();
    expect(penaltyUntil(verdict({ reason: "failure", decision: null }), 60_000, now)).toBeNull();
  });
});
