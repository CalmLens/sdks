import { describe, expect, test } from "bun:test";
import type { ModerationClient, Verdict } from "@calmlens/chat-kit";
import {
  decideEnforcement,
  type LiveMessage,
  LiveModerator,
  type LivePlatform,
} from "../src/index.ts";
import {
  BLOCKED_WORD,
  enforcementSettings,
  memoryLog,
  mockCalmLens,
  testModerator,
} from "../src/testing.ts";

const recordingPlatform = (failing: Partial<Record<"delete" | "timeout" | "ban", Error>> = {}) => {
  const actions: { action: string; messageId: string; seconds?: number }[] = [];
  const platform: LivePlatform = {
    prefix: "test:",
    maxTimeoutSeconds: 3_600,
    deleteMessage: async (message) => {
      actions.push({ action: "delete", messageId: message.id });
      if (failing.delete) throw failing.delete;
    },
    timeout: async (message, seconds) => {
      actions.push({ action: "timeout", messageId: message.id, seconds });
      if (failing.timeout) throw failing.timeout;
    },
    ban: async (message) => {
      actions.push({ action: "ban", messageId: message.id });
      if (failing.ban) throw failing.ban;
    },
  };
  return { platform, actions };
};

let nextId = 0;
const message = (overrides: Partial<LiveMessage> = {}): LiveMessage => ({
  id: `m${++nextId}`,
  channelId: "channel-1",
  authorId: "viewer-1",
  authorName: "viewer",
  text: "hello chat",
  privileged: false,
  ...overrides,
});

const setup = (
  settings = enforcementSettings(),
  options: {
    client?: ModerationClient;
    failureMode?: "open" | "closed";
    failing?: Parameters<typeof recordingPlatform>[0];
  } = {},
) => {
  const calmlens = mockCalmLens();
  const { platform, actions } = recordingPlatform(options.failing);
  const { log, lines } = memoryLog();
  const live = new LiveModerator({
    moderator: testModerator(options.client ?? calmlens, "test:", {
      failureMode: options.failureMode ?? "open",
    }),
    platform,
    settings,
    log,
  });
  return { live, calmlens, actions, lines };
};

describe("LiveModerator", () => {
  test("deletes a blocked message and leaves an allowed one", async () => {
    const { live, actions } = setup();
    const blocked = message({ text: `a ${BLOCKED_WORD} word` });
    await live.handle(message());
    await live.handle(blocked);

    expect(actions).toEqual([{ action: "delete", messageId: blocked.id }]);
  });

  test("sends the channel as the conversation and prefixed author IDs, with earlier messages as context", async () => {
    const { live, calmlens } = setup();
    await live.handle(message({ id: "a1", authorId: "42", text: "first" }));
    await live.handle(message({ id: "a2", authorId: "43", text: "second" }));

    const calls = calmlens.callsTo("text.classify");
    expect(calls[0]?.body).toMatchObject({ authorId: "test:42", externalId: "test:a1" });
    expect(calls[1]?.body).toMatchObject({ authorId: "test:43", externalId: "test:a2" });
    const firstAssetId = (await calmlens.assets.retrieveByExternalId({ externalId: "test:a1" })).id;
    expect(calls[1]?.body).toMatchObject({ context: { items: [{ assetId: firstAssetId }] } });
  });

  test("skips the broadcaster's and moderators' messages unless they're moderated too", async () => {
    const skipping = setup();
    await skipping.live.handle(message({ privileged: true, text: BLOCKED_WORD }));
    expect(skipping.calmlens.callsTo("text.classify")).toHaveLength(0);
    expect(skipping.actions).toHaveLength(0);

    const moderating = setup(enforcementSettings({ moderateModerators: true }));
    const privileged = message({ privileged: true, text: BLOCKED_WORD });
    await moderating.live.handle(privileged);
    expect(moderating.actions).toEqual([{ action: "delete", messageId: privileged.id }]);
  });

  test("handles a message delivered twice once", async () => {
    const { live, calmlens } = setup();
    const twice = message({ text: BLOCKED_WORD });
    await live.handle(twice);
    expect(await live.handle(twice)).toBeNull();
    expect(calmlens.callsTo("text.classify")).toHaveLength(1);
  });

  test("times out at the strike threshold and bans at the ban threshold, per author", async () => {
    const { live, actions } = setup(
      enforcementSettings({ strikesToTimeout: 2, strikesToBan: 3, timeoutSeconds: 120 }),
    );
    const first = message({ text: BLOCKED_WORD });
    const other = message({ authorId: "viewer-2", text: BLOCKED_WORD });
    const second = message({ text: BLOCKED_WORD });
    const third = message({ text: BLOCKED_WORD });
    for (const each of [first, other, second, third]) await live.handle(each);

    expect(actions).toEqual([
      { action: "delete", messageId: first.id },
      { action: "delete", messageId: other.id },
      { action: "delete", messageId: second.id },
      { action: "timeout", messageId: second.id, seconds: 120 },
      { action: "delete", messageId: third.id },
      { action: "ban", messageId: third.id },
    ]);
  });

  test("bans or times out at once on the configured decisions, capped at the platform's longest time-out", async () => {
    const { live, actions } = setup(
      enforcementSettings({
        banDecisions: new Set(["purged"]),
        timeoutDecisions: new Set(["blocked"]),
        timeoutSeconds: 86_400,
      }),
    );
    const blocked = message({ text: BLOCKED_WORD });
    const purged = message({ authorId: "viewer-2", text: "purge me" });
    await live.handle(blocked);
    await live.handle(purged);

    expect(actions).toEqual([
      { action: "delete", messageId: blocked.id },
      { action: "timeout", messageId: blocked.id, seconds: 3_600 },
      { action: "delete", messageId: purged.id },
      { action: "ban", messageId: purged.id },
    ]);
  });

  test("a failed check deletes only when failing closed, and never counts as a strike", async () => {
    const failingClient: ModerationClient = {
      text: { classify: async () => Promise.reject(new Error("CalmLens unreachable")) },
      assets: {
        create: async () => Promise.reject(new Error("unused")),
        completeBundle: async () => Promise.reject(new Error("unused")),
        waitForDecision: async () => Promise.reject(new Error("unused")),
        retrieveByExternalId: async () => Promise.reject(new Error("unused")),
      },
    };
    const open = setup(enforcementSettings({ strikesToTimeout: 1 }), { client: failingClient });
    await open.live.handle(message());
    expect(open.actions).toHaveLength(0);
    expect(open.lines.some((line) => line.level === "warn")).toBe(true);

    const closed = setup(enforcementSettings({ strikesToTimeout: 1 }), {
      client: failingClient,
      failureMode: "closed",
    });
    const failed = message();
    await closed.live.handle(failed);
    expect(closed.actions).toEqual([{ action: "delete", messageId: failed.id }]);
  });

  test("a dry run changes nothing on the platform but logs what it would do", async () => {
    const { live, actions, lines } = setup(enforcementSettings({ dryRun: true, strikesToBan: 1 }));
    const outcome = await live.handle(message({ text: BLOCKED_WORD }));

    expect(actions).toHaveLength(0);
    expect(outcome?.enforcement).toMatchObject({ delete: true, ban: true });
    expect(lines.filter((line) => line.details?.ban === true)).toHaveLength(1);
  });

  test("still times out when deleting fails, and reports the failure", async () => {
    const { live, actions } = setup(enforcementSettings({ strikesToTimeout: 1 }), {
      failing: { delete: new Error("message too old") },
    });
    const blocked = message({ text: BLOCKED_WORD });
    const outcome = await live.handle(blocked);

    expect(actions.map((entry) => entry.action)).toEqual(["delete", "timeout"]);
    expect(outcome?.errors.map((entry) => entry.action)).toEqual(["delete"]);
  });
});

describe("decideEnforcement", () => {
  const verdict = (overrides: Partial<Verdict>): Verdict => ({
    action: "remove",
    reason: "author",
    decision: "allowed",
    pendingReview: false,
    author: null,
    assetIds: [],
    ...overrides,
  });
  const now = 1_000_000;

  test("follows CalmLens author statuses only when enforcing them", () => {
    const suspended = verdict({ author: { status: "suspended", statusUntil: now + 90_500 } });
    const banned = verdict({ author: { status: "banned", statusUntil: null } });
    const enforcing = enforcementSettings({ enforceAuthorStatus: true });

    expect(decideEnforcement(suspended, enforcing, 0, 3_600, now)).toMatchObject({
      delete: true,
      timeoutSeconds: 91,
      ban: false,
    });
    expect(decideEnforcement(suspended, enforcing, 0, 60, now).timeoutSeconds).toBe(60);
    expect(decideEnforcement(banned, enforcing, 0, 60, now)).toMatchObject({ ban: true });
    expect(decideEnforcement(banned, enforcementSettings(), 0, 60, now)).toMatchObject({
      delete: true,
      timeoutSeconds: null,
      ban: false,
    });
  });

  test("does nothing to a delivered message", () => {
    const delivered = verdict({ action: "deliver", reason: "decision" });
    expect(
      decideEnforcement(delivered, enforcementSettings({ strikesToBan: 1 }), 5, 60, now),
    ).toMatchObject({ delete: false, ban: false, timeoutSeconds: null });
  });
});
