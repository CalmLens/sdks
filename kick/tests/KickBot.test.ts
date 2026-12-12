import { describe, expect, test } from "bun:test";
import { createSign, generateKeyPairSync } from "node:crypto";
import { SettingsError } from "@calmlens/chat-kit";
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
import { AppTokens, KickApi } from "../src/KickApi.ts";
import { KickBot } from "../src/KickBot.ts";

const BOT_ID = 900;
const CHANNEL_ID = 100;
const OTHER_CHANNEL_ID = 200;
const pem = () =>
  generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });

const setup = async ({
  settings = enforcementSettings(),
  respond,
  subscribed = [OTHER_CHANNEL_ID],
}: {
  settings?: EnforcementSettings;
  respond?: (request: RecordedRequest) => Response | unknown;
  subscribed?: number[];
} = {}) => {
  let keys = pem();
  let clock = Date.parse("2026-12-12T12:00:00Z");
  const kick = fakeFetch((request) => {
    const custom = respond?.(request);
    if (custom !== undefined) return custom;
    const path = request.url.pathname.replace("/public/v1/", "");
    const body = request.body as Record<string, string> | undefined;
    if (path === "/oauth/token") {
      return body?.grant_type === "client_credentials"
        ? { access_token: "app-token", expires_in: 3600 }
        : { access_token: "user-token", refresh_token: "rotated", expires_in: 3600 };
    }
    if (path === "users") return { data: [{ user_id: BOT_ID, name: "calmbot" }] };
    if (path === "channels") {
      return {
        data: [
          { broadcaster_user_id: CHANNEL_ID, slug: "mychannel" },
          { broadcaster_user_id: OTHER_CHANNEL_ID, slug: "otherchannel" },
        ],
      };
    }
    if (path === "events/subscriptions" && request.method === "GET") {
      const broadcaster = Number(request.url.searchParams.get("broadcaster_user_id"));
      return {
        data: subscribed.includes(broadcaster)
          ? [{ id: "s1", event: "chat.message.sent", version: 1, broadcaster_user_id: broadcaster }]
          : [],
      };
    }
    if (path === "events/subscriptions")
      return {
        data: [{ name: "chat.message.sent", version: 1, subscription_id: "s2", error: null }],
      };
    if (path === "public-key") return { data: { public_key: keys.publicKey } };
    if (path === "moderation/bans") return { data: {} };
    return new Response(null, { status: 204 });
  });
  const client = {
    tokenUrl: "https://id.kick.test/oauth/token",
    clientId: "cid",
    clientSecret: "secret",
  };
  const calmlens = mockCalmLens();
  const { log, lines } = memoryLog();
  const bot = new KickBot({
    api: new KickApi({
      apiUrl: "https://api.kick.test/public/v1/",
      userTokens: {
        accessToken: async () => "user-token",
        refresh: async () => "user-token",
      },
      appTokens: new AppTokens(client, kick.fetch),
      fetch: kick.fetch,
    }),
    moderator: testModerator(calmlens, "kick:"),
    settings,
    channels: ["mychannel", "otherchannel"],
    webhookPath: "/kick/webhook",
    log,
    now: () => clock,
  });
  await bot.start();

  let eventId = 0;
  const deliver = async (
    payload: unknown,
    { type = "chat.message.sent", sign = keys.privateKey, at = clock } = {},
  ) => {
    const body = JSON.stringify(payload);
    const id = `01J${++eventId}`;
    const timestamp = new Date(at).toISOString();
    const signature = createSign("RSA-SHA256")
      .update(`${id}.${timestamp}.${body}`)
      .sign(sign, "base64");
    const response = await bot.fetch(
      new Request("https://bot.test/kick/webhook", {
        method: "POST",
        headers: {
          "Kick-Event-Message-Id": id,
          "Kick-Event-Message-Timestamp": timestamp,
          "Kick-Event-Signature": signature,
          "Kick-Event-Type": type,
          "Kick-Event-Version": "1",
        },
        body,
      }),
    );
    await bot.idle();
    return response;
  };
  const calls = (path: string, method?: string) =>
    kick.requests.filter(
      (request) =>
        request.url.pathname === `/public/v1/${path}` &&
        (method === undefined || request.method === method),
    );
  return {
    bot,
    kick,
    calmlens,
    lines,
    deliver,
    calls,
    advance: (ms: number) => (clock += ms),
    rotateKey: () => {
      const old = keys;
      keys = pem();
      return old;
    },
  };
};

let messageId = 0;
const chat = (
  overrides: { content?: string; sender?: Record<string, unknown>; broadcaster?: number } = {},
) => ({
  message_id: `msg-${++messageId}`,
  broadcaster: { user_id: overrides.broadcaster ?? CHANNEL_ID, username: "streamer" },
  sender: { user_id: 555, username: "viewer", identity: { badges: [] }, ...overrides.sender },
  content: overrides.content ?? "hello chat",
  emotes: [],
  created_at: "2026-12-12T12:00:00Z",
});

describe("KickBot", () => {
  test("looks channels up and subscribes the app's webhook to the ones not yet subscribed", async () => {
    const { calls } = await setup();
    expect(calls("channels")[0]?.url.searchParams.getAll("slug")).toEqual([
      "mychannel",
      "otherchannel",
    ]);
    expect(calls("channels")[0]?.headers.get("Authorization")).toBe("Bearer app-token");
    expect(calls("users")[0]?.headers.get("Authorization")).toBe("Bearer user-token");
    expect(calls("events/subscriptions", "POST").map((request) => request.body)).toEqual([
      {
        broadcaster_user_id: CHANNEL_ID,
        events: [{ name: "chat.message.sent", version: 1 }],
        method: "webhook",
      },
    ]);
  });

  test("deletes a blocked message as the bot, reading emotes by name, and leaves an allowed one", async () => {
    const { deliver, kick, calmlens } = await setup();
    const blocked = chat({ content: `[emote:4148074:HYPERCLAP] ${BLOCKED_WORD}` });
    expect((await deliver(chat())).status).toBe(204);
    expect((await deliver(blocked)).status).toBe(204);

    const deletes = kick.requests.filter((request) => request.method === "DELETE");
    expect(deletes.map((request) => request.url.pathname)).toEqual([
      `/public/v1/chat/${blocked.message_id}`,
    ]);
    expect(deletes[0]?.headers.get("Authorization")).toBe("Bearer user-token");
    expect(calmlens.callsTo("text.classify")[1]?.body).toMatchObject({
      content: { plainText: `HYPERCLAP ${BLOCKED_WORD}` },
      authorId: "kick:555",
      externalId: `kick:${blocked.message_id}`,
    });
  });

  test("refuses webhooks with a bad signature or a stale timestamp", async () => {
    const { deliver, calmlens } = await setup();
    const stranger = pem();
    expect(
      (await deliver(chat({ content: BLOCKED_WORD }), { sign: stranger.privateKey })).status,
    ).toBe(401);
    expect(
      (await deliver(chat({ content: BLOCKED_WORD }), { at: Date.parse("2026-12-12T11:00:00Z") }))
        .status,
    ).toBe(400);
    expect(calmlens.callsTo("text.classify")).toHaveLength(0);
  });

  test("fetches Kick's key again when it was rotated, but not on every bad signature", async () => {
    const { deliver, rotateKey, advance, calls } = await setup();
    rotateKey();
    expect((await deliver(chat())).status).toBe(401);
    expect(calls("public-key")).toHaveLength(1);
    advance(6 * 60_000);
    expect((await deliver(chat())).status).toBe(204);
    expect(calls("public-key")).toHaveLength(2);
  });

  test("times out in whole minutes, then bans, with Kick's integer IDs", async () => {
    const { deliver, calls } = await setup({
      settings: enforcementSettings({ strikesToTimeout: 1, strikesToBan: 2, timeoutSeconds: 90 }),
    });
    await deliver(chat({ content: BLOCKED_WORD }));
    await deliver(chat({ content: BLOCKED_WORD }));
    expect(calls("moderation/bans", "POST").map((request) => request.body)).toEqual([
      {
        broadcaster_user_id: CHANNEL_ID,
        user_id: 555,
        reason: "CalmLens decision: blocked",
        duration: 2,
      },
      { broadcaster_user_id: CHANNEL_ID, user_id: 555, reason: "CalmLens decision: blocked" },
    ]);
  });

  test("leaves moderators, the broadcaster, the bot, other channels and other events alone", async () => {
    const { deliver, calmlens } = await setup();
    await deliver(
      chat({
        content: BLOCKED_WORD,
        sender: { identity: { badges: [{ type: "moderator", text: "Moderator" }] } },
      }),
    );
    await deliver(chat({ content: BLOCKED_WORD, sender: { user_id: CHANNEL_ID } }));
    await deliver(chat({ content: BLOCKED_WORD, sender: { user_id: BOT_ID } }));
    await deliver(chat({ content: BLOCKED_WORD, broadcaster: 999 }));
    expect(
      (await deliver(chat({ content: BLOCKED_WORD }), { type: "channel.followed" })).status,
    ).toBe(204);
    expect(calmlens.callsTo("text.classify")).toHaveLength(0);
  });

  test("handles a message Kick delivers twice once", async () => {
    const { deliver, calmlens } = await setup();
    const message = chat({ content: BLOCKED_WORD });
    await deliver(message);
    await deliver(message);
    expect(calmlens.callsTo("text.classify")).toHaveLength(1);
  });
});

describe("readConfig", () => {
  test("reads the channels and refuses none", () => {
    const env = {
      CALMLENS_API_KEY: "k",
      CALMLENS_PROJECT_ID: "p",
      KICK_CLIENT_ID: "c",
      KICK_CLIENT_SECRET: "s",
      KICK_CHANNELS: "MyChannel, other",
    };
    expect(readConfig(env).channels).toEqual(["mychannel", "other"]);
    expect(() => readConfig({ ...env, KICK_CHANNELS: "," })).toThrow(SettingsError);
  });
});
