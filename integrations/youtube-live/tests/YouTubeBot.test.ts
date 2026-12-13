import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { EnforcementSettings } from "@calmlens/live-chat";
import {
  BLOCKED_WORD,
  enforcementSettings,
  fakeFetch,
  memoryLog,
  mockCalmLens,
  type RecordedRequest,
  testModerator,
} from "@calmlens/live-chat/testing";
import { readConfig } from "../src/config.ts";
import { msUntilReset, pollIntervalMs, Quota } from "../src/Quota.ts";
import { YouTubeApi } from "../src/YouTubeApi.ts";
import { YouTubeBot } from "../src/YouTubeBot.ts";

/** 01:00 Pacific (09:00 UTC in December): 23 hours before the quota resets. */
const ONE_AM_PACIFIC = Date.parse("2026-12-12T09:00:00Z");
const CHAT_ID = "chat-1";
const BOT_CHANNEL = "UCbot";

const youtubeError = (status: number, reason: string) =>
  Response.json({ error: { code: status, errors: [{ reason }] } }, { status });

let itemId = 0;
const item = (
  overrides: { text?: string; type?: string; author?: Record<string, unknown>; at?: number } = {},
) => ({
  id: `item-${++itemId}`,
  snippet: {
    type: overrides.type ?? "textMessageEvent",
    publishedAt: new Date(overrides.at ?? ONE_AM_PACIFIC + 1_000).toISOString(),
    ...(overrides.type === "superChatEvent"
      ? { superChatDetails: { userComment: overrides.text ?? "" } }
      : { textMessageDetails: { messageText: overrides.text ?? "hello" } }),
  },
  authorDetails: {
    channelId: "UCviewer",
    displayName: "Viewer",
    isChatOwner: false,
    isChatModerator: false,
    ...overrides.author,
  },
});

const setup = ({
  pages = [] as unknown[],
  respond,
  settings = enforcementSettings(),
  videoId = "video-1" as string | null,
  dailyQuota = 10_000,
}: {
  pages?: unknown[];
  respond?: (request: RecordedRequest) => Response | unknown;
  settings?: EnforcementSettings;
  /** `null` for none. */
  videoId?: string | null;
  dailyQuota?: number;
} = {}) => {
  let clock = ONE_AM_PACIFIC;
  const now = () => clock;
  const remainingPages = [...pages];
  const api = fakeFetch((request) => {
    const custom = respond?.(request);
    if (custom !== undefined) return custom;
    const path = request.url.pathname.replace("/youtube/v3/", "");
    if (path === "channels") return { items: [{ id: BOT_CHANNEL }] };
    if (path === "videos")
      return { items: [{ liveStreamingDetails: { activeLiveChatId: CHAT_ID } }] };
    if (path === "liveBroadcasts") return { items: [{ snippet: { liveChatId: CHAT_ID } }] };
    if (path === "liveChat/messages" && request.method === "GET") {
      return remainingPages.shift() ?? { items: [], pollingIntervalMillis: 1000 };
    }
    if (path === "liveChat/bans") return { id: "ban-1" };
    return new Response(null, { status: 204 });
  });
  const quota = new Quota(dailyQuota, undefined, now);
  const { log, lines } = memoryLog();
  const calmlens = mockCalmLens();
  const bot = new YouTubeBot({
    api: new YouTubeApi({
      baseUrl: "https://youtube.test/youtube/v3/",
      tokens: { accessToken: async () => "token", refresh: async () => "token" },
      quota,
      fetch: api.fetch,
      sleep: async () => {},
    }),
    quota,
    moderator: testModerator(calmlens, "youtube:"),
    settings,
    videoId: videoId ?? undefined,
    actionReserve: 2_000,
    streamHours: 4,
    minPollMs: 2_000,
    idleCheckMs: 300_000,
    log,
    now,
  });
  const calls = (path: string, method = "GET") =>
    api.requests.filter(
      (request) => request.url.pathname === `/youtube/v3/${path}` && request.method === method,
    );
  return { bot, api, quota, calmlens, lines, calls, advance: (ms: number) => (clock += ms) };
};

describe("Quota", () => {
  test("resets at midnight Pacific and survives a restart within the day", async () => {
    expect(msUntilReset(Date.parse("2026-12-12T07:59:00Z"))).toBe(60_000);
    expect(msUntilReset(Date.parse("2026-07-12T06:59:30Z"))).toBe(30_000);

    const dir = await mkdtemp(join(tmpdir(), "youtube-quota-"));
    try {
      let clock = ONE_AM_PACIFIC;
      const file = join(dir, "quota.json");
      const first = new Quota(10_000, file, () => clock);
      await first.load();
      await first.spend("liveChatBans.insert");
      await first.spend("liveChatMessages.list");

      const restarted = new Quota(10_000, file, () => clock);
      await restarted.load();
      expect(restarted.spent).toBe(205);
      clock += 23 * 3_600_000;
      expect(restarted.spent).toBe(0);
    } finally {
      await rm(dir, { recursive: true });
    }
  });

  test("spaces polls so the units left after the reserve last the planned hours of chat", async () => {
    const quota = new Quota(10_000, undefined, () => ONE_AM_PACIFIC);
    // 8,000 units for polling are 1,600 polls over 4 hours: one every 9 seconds.
    expect(pollIntervalMs({ quota, reserve: 2_000, streamHours: 4, minMs: 2_000 })).toBe(9_000);
    expect(pollIntervalMs({ quota, reserve: 2_000, streamHours: 4, minMs: 20_000 })).toBe(20_000);

    // Two hours in, with half the polls spent, the pace holds.
    for (let poll = 0; poll < 800; poll++) await quota.spend("liveChatMessages.list");
    await quota.addLive(2 * 3_600_000);
    expect(pollIntervalMs({ quota, reserve: 2_000, streamHours: 4, minMs: 2_000 })).toBe(9_000);

    for (let poll = 0; poll < 800; poll++) await quota.spend("liveChatMessages.list");
    expect(pollIntervalMs({ quota, reserve: 2_000, streamHours: 4, minMs: 2_000 })).toBe(
      Number.POSITIVE_INFINITY,
    );
  });
});

describe("YouTubeBot", () => {
  test("finds the video's live chat, then deletes a blocked message and leaves the rest", async () => {
    const blocked = item({ text: `so ${BLOCKED_WORD}` });
    const { bot, calls, calmlens } = setup({
      pages: [{ items: [item(), blocked], nextPageToken: "page-2", pollingIntervalMillis: 3_000 }],
    });

    expect(await bot.tick()).toBe(0);
    expect(calls("videos")[0]?.url.searchParams.get("id")).toBe("video-1");
    expect(bot.liveChatId).toBe(CHAT_ID);

    // 2 units to find the chat, 5 for this poll and 20 for the deletion leave 7,973 above the
    // reserve: 1,594 polls over 4 hours, one every 9,034 ms.
    expect(await bot.tick()).toBe(9_034);
    const list = calls("liveChat/messages")[0]!;
    expect(list.url.searchParams.get("liveChatId")).toBe(CHAT_ID);
    expect(list.url.searchParams.get("part")).toBe("snippet,authorDetails");
    expect(
      calls("liveChat/messages", "DELETE").map((request) => request.url.searchParams.get("id")),
    ).toEqual([blocked.id]);
    expect(calmlens.callsTo("text.classify")[1]?.body).toMatchObject({
      authorId: "youtube:UCviewer",
      externalId: `youtube:${blocked.id}`,
    });

    await bot.tick();
    expect(calls("liveChat/messages")[1]?.url.searchParams.get("pageToken")).toBe("page-2");
  });

  test("waits as long as YouTube asks when that is longer than the quota's pace", async () => {
    const { bot } = setup({ pages: [{ items: [], pollingIntervalMillis: 15_000 }] });
    await bot.tick();
    expect(await bot.tick()).toBe(15_000);
  });

  test("follows the signed-in channel's live broadcast without a video ID", async () => {
    const { bot, calls } = setup({ videoId: null });
    await bot.tick();
    const broadcasts = calls("liveBroadcasts")[0]!;
    expect(broadcasts.url.searchParams.get("broadcastStatus")).toBe("active");
    expect(broadcasts.url.searchParams.has("mine")).toBe(false);
    expect(bot.liveChatId).toBe(CHAT_ID);
  });

  test("checks Super Chat comments, and skips history, the owner, moderators and the bot", async () => {
    const superChat = item({ type: "superChatEvent", text: BLOCKED_WORD });
    const { bot, calls, calmlens } = setup({
      pages: [
        {
          items: [
            item({ text: BLOCKED_WORD, at: ONE_AM_PACIFIC - 60_000 }),
            item({ text: BLOCKED_WORD, author: { isChatOwner: true } }),
            item({ text: BLOCKED_WORD, author: { isChatModerator: true } }),
            item({ text: BLOCKED_WORD, author: { channelId: BOT_CHANNEL } }),
            item({ type: "superStickerEvent" }),
            superChat,
          ],
        },
      ],
    });
    await bot.tick();
    await bot.tick();
    expect(calmlens.callsTo("text.classify")).toHaveLength(1);
    expect(
      calls("liveChat/messages", "DELETE").map((request) => request.url.searchParams.get("id")),
    ).toEqual([superChat.id]);
  });

  test("times out with a temporary ban capped at a day, and bans for good", async () => {
    const { bot, calls } = setup({
      settings: enforcementSettings({
        strikesToTimeout: 1,
        strikesToBan: 2,
        timeoutSeconds: 172_800,
      }),
      pages: [{ items: [item({ text: BLOCKED_WORD })] }, { items: [item({ text: BLOCKED_WORD })] }],
    });
    await bot.tick();
    await bot.tick();
    await bot.tick();
    expect(calls("liveChat/bans", "POST").map((request) => request.body)).toEqual([
      {
        snippet: {
          liveChatId: CHAT_ID,
          type: "temporary",
          banDurationSeconds: 86_400,
          bannedUserDetails: { channelId: "UCviewer" },
        },
      },
      {
        snippet: {
          liveChatId: CHAT_ID,
          type: "permanent",
          bannedUserDetails: { channelId: "UCviewer" },
        },
      },
    ]);
    expect(calls("liveChat/bans", "POST")[0]?.url.searchParams.get("part")).toBe("snippet");
  });

  test("stops polling before the action reserve and waits for the reset, still deleting", async () => {
    const { bot, calls, quota, lines } = setup({
      dailyQuota: 2_000 + 5 * 3,
      pages: [{ items: [] }, { items: [item({ text: BLOCKED_WORD })] }],
    });
    await bot.tick(); // channels.list + videos.list: 2 units
    await bot.tick(); // 5 units
    await bot.tick(); // 5 units, and a 20-unit delete from the reserve
    expect(calls("liveChat/messages")).toHaveLength(2);
    expect(calls("liveChat/messages", "DELETE")).toHaveLength(1);

    const wait = await bot.tick();
    expect(calls("liveChat/messages")).toHaveLength(2);
    expect(wait).toBeGreaterThan(23 * 3_600_000);
    expect(quota.spent).toBe(2 + 5 + 5 + 20);
    expect(
      lines.some(
        (line) => line.level === "error" && line.details?.call === "liveChatMessages.list",
      ),
    ).toBe(true);
  });

  test("YouTube's quotaExceeded stops every call until the reset", async () => {
    const { bot, calls, quota } = setup({
      respond: (request) =>
        request.url.pathname.endsWith("liveChat/messages")
          ? youtubeError(403, "quotaExceeded")
          : undefined,
    });
    await bot.tick();
    expect(await bot.tick()).toBeGreaterThan(23 * 3_600_000);
    expect(quota.remaining).toBe(0);
    await bot.tick();
    expect(calls("liveChat/messages")).toHaveLength(1);
  });

  test("leaves a chat that ended or went offline and looks for the next one", async () => {
    let ended = true;
    const { bot, calls } = setup({
      respond: (request) =>
        ended && request.url.pathname.endsWith("liveChat/messages")
          ? youtubeError(403, "liveChatEnded")
          : undefined,
    });
    await bot.tick();
    expect(await bot.tick()).toBe(300_000);
    expect(bot.liveChatId).toBeNull();

    ended = false;
    await bot.tick();
    expect(calls("videos")).toHaveLength(2);
    expect(bot.liveChatId).toBe(CHAT_ID);

    const offline = setup({ pages: [{ items: [], offlineAt: "2026-12-12T10:00:00Z" }] });
    await offline.bot.tick();
    expect(await offline.bot.tick()).toBe(300_000);
    expect(offline.bot.liveChatId).toBeNull();
  });
});

describe("readConfig", () => {
  test("keeps the quota file beside the tokens", () => {
    const config = readConfig({
      CALMLENS_API_KEY: "k",
      CALMLENS_PROJECT_ID: "p",
      YOUTUBE_CLIENT_ID: "c",
      YOUTUBE_CLIENT_SECRET: "s",
      YOUTUBE_TOKEN_FILE: "/data/youtube-tokens.json",
      YOUTUBE_DAILY_QUOTA: "50000",
    });
    expect(config.quotaFile).toBe("/data/youtube-quota.json");
    expect(config.dailyQuota).toBe(50_000);
  });
});
