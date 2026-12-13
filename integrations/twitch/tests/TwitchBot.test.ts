import { describe, expect, test } from "bun:test";
import { SettingsError } from "@calmlens/chat-kit";
import type { EnforcementSettings } from "@calmlens/live-chat";
import { OAuthTokens, type Outcome } from "@calmlens/live-chat";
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
import type { Socket } from "../src/EventSub.ts";
import { Helix } from "../src/Helix.ts";
import { TwitchBot } from "../src/TwitchBot.ts";

const BOT_ID = "900";
const CHANNEL_ID = "100";

class FakeSocket implements Socket {
  onmessage: Socket["onmessage"] = null;
  onclose: Socket["onclose"] = null;
  onerror: Socket["onerror"] = null;
  closed: { code?: number; reason?: string } | null = null;
  constructor(readonly url: string) {}
  close(code?: number, reason?: string) {
    this.closed = { code, reason };
    this.onclose?.({ code: code ?? 1000, reason: reason ?? "" });
  }
  send(frame: unknown) {
    this.onmessage?.({ data: JSON.stringify(frame) });
  }
  welcome(id: string, keepaliveSeconds = 10) {
    this.send({
      metadata: { message_id: `w-${id}`, message_type: "session_welcome" },
      payload: {
        session: { id, keepalive_timeout_seconds: keepaliveSeconds, reconnect_url: null },
      },
    });
  }
}

let frameId = 0;
const notification = (type: string, event: unknown, messageId = `n${++frameId}`) => ({
  metadata: { message_id: messageId, message_type: "notification", subscription_type: type },
  payload: { subscription: { type }, event },
});

let chatId = 0;
const chat = (overrides: Record<string, unknown> = {}) => ({
  broadcaster_user_id: CHANNEL_ID,
  chatter_user_id: "555",
  chatter_user_login: "viewer",
  message_id: `msg-${++chatId}`,
  message: { text: "hello chat", fragments: [] },
  badges: [],
  source_broadcaster_user_id: null,
  ...overrides,
});

const twitchApi = (respond: (request: RecordedRequest) => Response | unknown = () => undefined) =>
  fakeFetch((request) => {
    const custom = respond(request);
    if (custom !== undefined) return custom;
    const path = request.url.pathname;
    if (path === "/oauth2/validate") return { user_id: BOT_ID, login: "calmbot", scopes: [] };
    if (path === "/oauth2/token")
      return { access_token: "fresh", refresh_token: "rotated", expires_in: 3600 };
    if (path === "/helix/users") return { data: [{ id: CHANNEL_ID }] };
    if (path === "/helix/eventsub/subscriptions") return new Response("{}", { status: 202 });
    if (path === "/helix/moderation/bans") return { data: [{}] };
    return new Response(null, { status: 204 });
  });

const setup = async ({
  settings = enforcementSettings(),
  autoMod = "off" as "off" | "deny" | "decide",
  respond,
  keepaliveMarginMs,
  keepaliveSeconds = 10,
}: {
  keepaliveSeconds?: number;
  settings?: EnforcementSettings;
  autoMod?: "off" | "deny" | "decide";
  respond?: (request: RecordedRequest) => Response | unknown;
  keepaliveMarginMs?: number;
} = {}) => {
  const api = twitchApi(respond);
  const sockets: FakeSocket[] = [];
  const calmlens = mockCalmLens();
  const { log, lines } = memoryLog();
  const outcomes: Outcome[] = [];
  const waits: number[] = [];
  const tokens = new OAuthTokens({
    client: {
      tokenUrl: "https://id.twitch.test/oauth2/token",
      clientId: "cid",
      clientSecret: "secret",
    },
    refreshToken: "initial",
    fetch: api.fetch,
  });
  const bot = new TwitchBot({
    helix: new Helix({
      helixUrl: "https://api.twitch.test/helix/",
      authUrl: "https://id.twitch.test/oauth2/",
      clientId: "cid",
      tokens,
      fetch: api.fetch,
      sleep: async (ms) => void waits.push(ms),
    }),
    moderator: testModerator(calmlens, "twitch:"),
    settings,
    channels: ["somechannel"],
    autoMod,
    eventSubUrl: "wss://eventsub.test/ws",
    log,
    onOutcome: (outcome) => outcomes.push(outcome),
    createSocket: (url) => {
      const socket = new FakeSocket(url);
      sockets.push(socket);
      return socket;
    },
    reconnectDelayMs: 5,
    ...(keepaliveMarginMs !== undefined && { keepaliveMarginMs }),
  });
  await bot.start();
  const socket = sockets[0]!;
  socket.welcome("session-1", keepaliveSeconds);
  await Bun.sleep(0);
  const receive = async (frame: unknown, on: FakeSocket = sockets.at(-1)!) => {
    on.send(frame);
    await bot.idle();
  };
  const helixCalls = (path: string) =>
    api.requests.filter((request) => request.url.pathname === path);
  return { bot, api, sockets, calmlens, lines, outcomes, waits, receive, helixCalls };
};

const until = async (condition: () => boolean) => {
  for (let waited = 0; !condition(); waited += 2) {
    if (waited > 2_000) throw new Error("timed out waiting");
    await Bun.sleep(2);
  }
};

describe("TwitchBot", () => {
  test("subscribes to the channel's chat as the bot account, with AutoMod holds when enabled", async () => {
    const { bot, helixCalls } = await setup({ autoMod: "deny" });
    const subscriptions = helixCalls("/helix/eventsub/subscriptions");

    expect(subscriptions.map((request) => request.body)).toEqual([
      {
        type: "channel.chat.message",
        version: "1",
        condition: { broadcaster_user_id: CHANNEL_ID, user_id: BOT_ID },
        transport: { method: "websocket", session_id: "session-1" },
      },
      {
        type: "automod.message.hold",
        version: "2",
        condition: { broadcaster_user_id: CHANNEL_ID, moderator_user_id: BOT_ID },
        transport: { method: "websocket", session_id: "session-1" },
      },
    ]);
    expect(subscriptions[0]?.headers.get("Client-Id")).toBe("cid");
    expect(subscriptions[0]?.headers.get("Authorization")).toBe("Bearer fresh");
    expect(helixCalls("/helix/users")[0]?.url.searchParams.get("login")).toBe("somechannel");
    await bot.stop();
  });

  test("deletes a blocked message as the bot and leaves an allowed one", async () => {
    const { bot, receive, helixCalls, calmlens } = await setup();
    const blocked = chat({ message: { text: `\u0001ACTION says ${BLOCKED_WORD}\u0001` } });
    await receive(notification("channel.chat.message", chat()));
    await receive(notification("channel.chat.message", blocked));

    const deletes = helixCalls("/helix/moderation/chat");
    expect(deletes).toHaveLength(1);
    expect(deletes[0]?.method).toBe("DELETE");
    expect(Object.fromEntries(deletes[0]!.url.searchParams)).toEqual({
      broadcaster_id: CHANNEL_ID,
      moderator_id: BOT_ID,
      message_id: blocked.message_id,
    });
    expect(calmlens.callsTo("text.classify")[1]?.body).toMatchObject({
      content: { plainText: `says ${BLOCKED_WORD}` },
      authorId: "twitch:555",
      externalId: `twitch:${blocked.message_id}`,
    });
    await bot.stop();
  });

  test("times a repeat offender out, then bans them, through the bans endpoint", async () => {
    const { bot, receive, helixCalls } = await setup({
      settings: enforcementSettings({ strikesToTimeout: 1, strikesToBan: 2, timeoutSeconds: 300 }),
    });
    await receive(notification("channel.chat.message", chat({ message: { text: BLOCKED_WORD } })));
    await receive(notification("channel.chat.message", chat({ message: { text: BLOCKED_WORD } })));

    const bans = helixCalls("/helix/moderation/bans");
    expect(bans.map((request) => (request.body as { data: unknown }).data)).toEqual([
      { user_id: "555", reason: "CalmLens decision: blocked", duration: 300 },
      { user_id: "555", reason: "CalmLens decision: blocked" },
    ]);
    expect(bans[0]?.url.searchParams.get("moderator_id")).toBe(BOT_ID);
    await bot.stop();
  });

  test("leaves moderators, the bot itself and other channels' shared-chat messages alone", async () => {
    const { bot, receive, calmlens, helixCalls } = await setup();
    await receive(
      notification(
        "channel.chat.message",
        chat({ badges: [{ set_id: "moderator" }], message: { text: BLOCKED_WORD } }),
      ),
    );
    await receive(
      notification(
        "channel.chat.message",
        chat({ chatter_user_id: CHANNEL_ID, message: { text: BLOCKED_WORD } }),
      ),
    );
    await receive(
      notification(
        "channel.chat.message",
        chat({ chatter_user_id: BOT_ID, message: { text: BLOCKED_WORD } }),
      ),
    );
    await receive(
      notification(
        "channel.chat.message",
        chat({ source_broadcaster_user_id: "777", message: { text: BLOCKED_WORD } }),
      ),
    );

    expect(calmlens.callsTo("text.classify")).toHaveLength(0);
    expect(helixCalls("/helix/moderation/chat")).toHaveLength(0);
    await bot.stop();
  });

  test("refreshes a refused token and waits out Twitch's rate limit before deleting", async () => {
    let deleteAttempts = 0;
    const reset = Math.floor(Date.now() / 1000) + 2;
    const { bot, receive, helixCalls, waits, outcomes } = await setup({
      respond: (request) => {
        if (request.url.pathname !== "/helix/moderation/chat") return undefined;
        deleteAttempts++;
        if (deleteAttempts === 1) return new Response("", { status: 401 });
        if (deleteAttempts === 2) {
          return new Response("", { status: 429, headers: { "Ratelimit-Reset": String(reset) } });
        }
        return undefined;
      },
    });
    const tokenCallsBefore = helixCalls("/oauth2/token").length;
    await receive(notification("channel.chat.message", chat({ message: { text: BLOCKED_WORD } })));

    expect(helixCalls("/oauth2/token")).toHaveLength(tokenCallsBefore + 1);
    expect(helixCalls("/oauth2/token").at(-1)?.body).toMatchObject({ refresh_token: "rotated" });
    expect(deleteAttempts).toBe(3);
    expect(waits).toHaveLength(1);
    expect(waits[0]).toBeGreaterThan(500);
    expect(outcomes[0]?.errors).toEqual([]);
    await bot.stop();
  });

  test("a message already gone counts as deleted", async () => {
    const { bot, receive, outcomes } = await setup({
      respond: (request) =>
        request.url.pathname === "/helix/moderation/chat"
          ? new Response('{"message":"message not found"}', { status: 404 })
          : undefined,
    });
    await receive(notification("channel.chat.message", chat({ message: { text: BLOCKED_WORD } })));
    expect(outcomes[0]?.errors).toEqual([]);
    await bot.stop();
  });

  test("decides AutoMod holds: denies what CalmLens removes and, when deciding, allows the rest", async () => {
    const deciding = await setup({ autoMod: "decide" });
    const held = (text: string) => ({
      broadcaster_user_id: CHANNEL_ID,
      user_id: "555",
      user_login: "viewer",
      message_id: `held-${text}`,
      message: { text, fragments: [] },
      reason: "automod",
    });
    await deciding.receive(notification("automod.message.hold", held(BLOCKED_WORD)));
    await deciding.receive(notification("automod.message.hold", held("fine")));
    expect(
      deciding.helixCalls("/helix/moderation/automod/message").map((request) => request.body),
    ).toEqual([
      { user_id: BOT_ID, msg_id: `held-${BLOCKED_WORD}`, action: "DENY" },
      { user_id: BOT_ID, msg_id: "held-fine", action: "ALLOW" },
    ]);
    expect(deciding.helixCalls("/helix/moderation/chat")).toHaveLength(0);
    await deciding.bot.stop();

    const denying = await setup({ autoMod: "deny" });
    await denying.receive(notification("automod.message.hold", held("fine")));
    expect(denying.helixCalls("/helix/moderation/automod/message")).toHaveLength(0);
    await denying.bot.stop();
  });

  test("handles a notification Twitch sends twice once", async () => {
    const { bot, receive, calmlens } = await setup();
    const frame = notification(
      "channel.chat.message",
      chat({ message: { text: BLOCKED_WORD } }),
      "same-id",
    );
    await receive(frame);
    await receive(frame);
    expect(calmlens.callsTo("text.classify")).toHaveLength(1);
    await bot.stop();
  });

  test("follows a reconnect message to the new URL, keeping its subscriptions", async () => {
    const { bot, sockets, receive, helixCalls, calmlens } = await setup();
    const first = sockets[0]!;
    first.send({
      metadata: { message_id: "r1", message_type: "session_reconnect" },
      payload: {
        session: {
          id: "session-1",
          keepalive_timeout_seconds: null,
          reconnect_url: "wss://edge.test/ws?id=2",
        },
      },
    });
    const second = sockets[1]!;
    expect(second.url).toBe("wss://edge.test/ws?id=2");
    expect(first.closed).toBeNull();
    second.welcome("session-1");
    await Bun.sleep(0);
    expect(first.closed).not.toBeNull();

    await receive(
      notification("channel.chat.message", chat({ message: { text: "after reconnect" } })),
      second,
    );
    expect(calmlens.callsTo("text.classify")).toHaveLength(1);
    expect(helixCalls("/helix/eventsub/subscriptions")).toHaveLength(1);
    expect(sockets).toHaveLength(2);
    await bot.stop();
  });

  test("starts a new session and subscribes again when keepalives stop or the connection drops", async () => {
    const { bot, sockets, helixCalls } = await setup({
      keepaliveMarginMs: 20,
      keepaliveSeconds: 0,
    });
    await until(() => sockets.length === 2);
    expect(sockets[0]!.closed?.code).toBe(4000);
    expect(sockets[1]!.url).toBe("wss://eventsub.test/ws");

    sockets[1]!.welcome("session-2", 10);
    await Bun.sleep(5);
    sockets[1]!.close(4006, "network error");
    await until(() => sockets.length === 3);
    sockets[2]!.welcome("session-3", 10);
    await Bun.sleep(5);

    const sessions = helixCalls("/helix/eventsub/subscriptions").map(
      (request) => (request.body as { transport: { session_id: string } }).transport.session_id,
    );
    expect(sessions).toEqual(["session-1", "session-2", "session-3"]);
    await bot.stop();
  });
});

describe("readConfig", () => {
  test("reads the channels and AutoMod mode", () => {
    const env = {
      CALMLENS_API_KEY: "k",
      CALMLENS_PROJECT_ID: "p",
      TWITCH_CLIENT_ID: "c",
      TWITCH_CLIENT_SECRET: "s",
      TWITCH_CHANNELS: "#First, second ,",
      TWITCH_AUTOMOD: "decide",
    };
    const config = readConfig(env);
    expect(config.channels).toEqual(["first", "second"]);
    expect(config.autoMod).toBe("decide");
    expect(() => readConfig({ ...env, TWITCH_CHANNELS: " , " })).toThrow(SettingsError);
  });
});
