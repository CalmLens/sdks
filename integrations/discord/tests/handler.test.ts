import { describe, expect, test } from "bun:test";
import { Moderator } from "@calmlens/chat-kit";
import {
  createMockApiKey,
  InMemoryMockDatabaseStorage,
  MockCalmLensServerClient,
} from "calmlens/testing";
import { DiscordApi } from "../src/DiscordApi.ts";
import { createDispatchHandler, type GatewayMessage } from "../src/handler.ts";

const NOW = Date.parse("2026-12-12T12:00:00Z");

interface SentRequest {
  method: string;
  path: string;
  headers: Headers;
  body: any;
}

const setup = ({
  timeoutSeconds = 0,
  mentionLimit = 0,
  checkNames = false,
  exemptRoleIds = [] as string[],
  guildIds = [] as string[],
  channelIds = [] as string[],
  responses = [] as Response[],
  // The channels GET /channels/:id answers with, by ID.
  channels = {} as Record<string, { type: number; parent_id?: string }>,
  onRemoved = undefined as Parameters<typeof createDispatchHandler>[0]["onRemoved"],
} = {}) => {
  const databaseStorage = new InMemoryMockDatabaseStorage();
  const calmlens = new MockCalmLensServerClient({
    apiKey: createMockApiKey(),
    mockOptions: {
      databaseStorage,
      completeProcessing: true,
      moderate: async ({ asset, content }) => {
        if (asset.type === "bundle") {
          const parts = (await databaseStorage.listAssets(asset.projectId)).filter(
            (part) => part.parentId === asset.id,
          );
          if (parts.some((part) => part.classification.moderation.decision === null)) {
            return "pending";
          }
          return parts.some((part) => part.classification.moderation.decision === "blocked")
            ? "blocked"
            : "allowed";
        }
        const text = content.text ?? new TextDecoder().decode(content.bytes ?? new Uint8Array());
        return text.includes("forbidden") ? "blocked" : "allowed";
      },
    },
  });
  const requests: SentRequest[] = [];
  const sleeps: number[] = [];
  const discord = new DiscordApi({
    token: "bot-token",
    fetch: (async (input: string, init: RequestInit = {}) => {
      requests.push({
        method: init.method ?? "GET",
        path: new URL(input).pathname.replace("/api/v10", ""),
        headers: new Headers(init.headers),
        body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
      });
      const channel = /^.*\/channels\/([^/]+)$/.exec(new URL(input).pathname)?.[1];
      if ((init.method ?? "GET") === "GET" && channel) {
        const found = channels[channel] ?? { type: 0 };
        return Response.json({ id: channel, ...found });
      }
      return responses.shift() ?? new Response(null, { status: 204 });
    }) as typeof fetch,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  });
  const handle = createDispatchHandler({
    config: {
      timeoutSeconds,
      mentionLimit,
      checkNames,
      logChannelId: "log-channel",
      guildIds: new Set(guildIds),
      channelIds: new Set(channelIds),
      exemptRoleIds: new Set(exemptRoleIds),
    },
    onRemoved,
    moderator: new Moderator({
      client: calmlens,
      externalIdPrefix: "discord:",
      settings: {
        timeoutMs: 5_000,
        failureMode: "open",
        removeDecisions: new Set(["blocked"]),
        contextMessages: 5,
        moderateImages: true,
      },
    }),
    discord,
    log: { warn: () => {}, error: () => {} },
    now: () => NOW,
  });
  return { calmlens, requests, sleeps, handle };
};

const message = (overrides: Partial<GatewayMessage> = {}): GatewayMessage => ({
  id: "m1",
  channel_id: "c1",
  guild_id: "g1",
  content: "hello",
  author: { id: "u1" },
  member: { roles: [] },
  attachments: [],
  ...overrides,
});

const create = (overrides: Partial<GatewayMessage> = {}) => ({
  t: "MESSAGE_CREATE",
  d: message(overrides),
});

describe("Discord bot", () => {
  test("deletes a blocked message and reports it, leaving allowed ones, without bundling text-only messages", async () => {
    const { handle, calmlens, requests } = setup();
    await handle(create({ id: "ok" }));
    await handle(create({ id: "bad", content: "forbidden" }));

    expect(calmlens.callsTo("text.classify")).toHaveLength(2);
    expect(calmlens.callsTo("assets.create")).toHaveLength(0);
    expect(calmlens.callsTo("assets.completeBundle")).toHaveLength(0);
    expect(calmlens.callsTo("assets.waitForDecision")).toHaveLength(0);

    expect(requests.map((request) => `${request.method} ${request.path}`)).toEqual([
      "DELETE /channels/c1/messages/bad",
      "POST /channels/log-channel/messages",
    ]);
    expect(requests[0]?.headers.get("authorization")).toBe("Bot bot-token");
    expect(decodeURIComponent(requests[0]?.headers.get("x-audit-log-reason") ?? "")).toContain(
      "blocked",
    );
    expect(requests[1]?.body.allowed_mentions).toEqual({ parse: [] });
  });

  test("times the author out when timeouts are on", async () => {
    const { handle, requests } = setup({ timeoutSeconds: 600 });
    await handle(create({ content: "forbidden" }));

    const timeout = requests.find((request) => request.method === "PATCH");
    expect(timeout?.path).toBe("/guilds/g1/members/u1");
    expect(timeout?.body).toEqual({
      communication_disabled_until: new Date(NOW + 600_000).toISOString(),
    });
  });

  test("deletes a message over the mention limit and times its author out, without a check", async () => {
    const { handle, calmlens, requests } = setup({ timeoutSeconds: 600, mentionLimit: 3 });
    const people = (...ids: string[]) => ids.map((id) => ({ id }));
    // Repeats count once, and roles count with people: three here, at the limit.
    await handle(
      create({ id: "at", mentions: people("a", "a", "b"), mention_roles: ["mods", "mods"] }),
    );
    expect(requests).toEqual([]);
    expect(calmlens.callsTo("text.classify")).toHaveLength(1);

    await handle(create({ id: "over", mentions: people("a", "b", "c"), mention_roles: ["mods"] }));
    expect(requests.map(({ method, path }) => `${method} ${path}`)).toEqual([
      "DELETE /channels/c1/messages/over",
      "PATCH /guilds/g1/members/u1",
      "POST /channels/log-channel/messages",
    ]);
    expect(calmlens.callsTo("text.classify")).toHaveLength(1);
  });

  test("removes a member's messages while their display name breaks the policy, checking each name once", async () => {
    const { handle, calmlens, requests } = setup({ timeoutSeconds: 600, checkNames: true });
    const author = { id: "u1", username: "fine", global_name: "forbidden name" };
    await handle(create({ id: "one", author }));
    await handle(create({ id: "two", author }));
    const sent = () =>
      requests
        .filter(({ method }) => method !== "POST")
        .map(({ method, path }) => `${method} ${path}`);
    const removed = [
      "DELETE /channels/c1/messages/one",
      "PATCH /guilds/g1/members/u1",
      "DELETE /channels/c1/messages/two",
      "PATCH /guilds/g1/members/u1",
    ];
    expect(sent()).toEqual(removed);
    // Two messages and one name.
    expect(calmlens.callsTo("text.classify")).toHaveLength(3);

    // The server's own nickname is the name shown, and it's fine.
    await handle(create({ id: "three", author, member: { roles: [], nick: "Dex" } }));
    expect(sent()).toEqual(removed);
    expect(calmlens.callsTo("text.classify")).toHaveLength(5);
  });

  test("bundles image attachments by their URL, ignores non-image files and sends the message link", async () => {
    const { handle, calmlens, requests } = setup();
    calmlens.serveUrl("https://cdn.discordapp.test/a.png?ex=1", {
      content: "forbidden",
      type: "image/png",
    });
    await handle(
      create({
        content: "",
        attachments: [
          {
            id: "a1",
            filename: "a.png",
            url: "https://cdn.discordapp.test/a.png?ex=1",
            content_type: "image/png",
          },
          {
            id: "a2",
            filename: "notes.txt",
            url: "https://cdn.discordapp.test/n.txt",
            content_type: "text/plain",
          },
        ],
      }),
    );

    expect(calmlens.callsTo("assets.classify")).toHaveLength(0);
    expect(calmlens.callsTo("text.classify")).toHaveLength(0);
    expect(calmlens.callsTo("assets.completeBundle")).toHaveLength(1);
    const bundle = await calmlens.assets.retrieveByExternalId({ externalId: "discord:m1" });
    expect(bundle).toMatchObject({
      type: "bundle",
      externalUrl: "https://discord.com/channels/g1/c1/m1",
    });
    const children = await calmlens.assets.listChildren({ assetId: bundle.id });
    expect(children.items.map((part) => part.name)).toEqual(["a.png"]);
    expect(requests[0]?.method).toBe("DELETE");
  });

  test("bundles text and image attachments together under one decision", async () => {
    const { handle, calmlens, requests } = setup();
    calmlens.serveUrl("https://cdn.discordapp.test/clean.png", {
      content: "a sunset",
      type: "image/png",
    });
    await handle(
      create({
        id: "combo",
        content: "forbidden caption",
        attachments: [
          {
            id: "a1",
            filename: "clean.png",
            url: "https://cdn.discordapp.test/clean.png",
            content_type: "image/png",
          },
        ],
      }),
    );

    expect(calmlens.callsTo("text.classify")).toHaveLength(0);
    expect(calmlens.callsTo("assets.classify")).toHaveLength(0);
    expect(calmlens.callsTo("assets.completeBundle")).toHaveLength(1);
    const bundle = await calmlens.assets.retrieveByExternalId({ externalId: "discord:combo" });
    const children = await calmlens.assets.listChildren({ assetId: bundle.id });
    expect(children.items.map((part) => part.name).sort()).toEqual(["clean.png", "text"]);
    expect(requests[0]).toMatchObject({
      method: "DELETE",
      path: "/channels/c1/messages/combo",
    });
  });

  test("moderates edited messages that include image attachments as a fresh bundle", async () => {
    const { handle, calmlens, requests } = setup();
    calmlens.serveUrl("https://cdn.discordapp.test/clean.png", {
      content: "a sunset",
      type: "image/png",
    });
    const attachments = [
      {
        id: "a1",
        filename: "clean.png",
        url: "https://cdn.discordapp.test/clean.png",
        content_type: "image/png",
      },
    ];
    await handle(create({ id: "edited-img", content: "nice sunset", attachments }));
    expect(requests).toHaveLength(0);

    await handle({
      t: "MESSAGE_UPDATE",
      d: message({
        id: "edited-img",
        content: "forbidden",
        edited_timestamp: "2026-12-12T12:00:00Z",
        attachments,
      }),
    });

    expect(calmlens.callsTo("assets.completeBundle")).toHaveLength(2);
    expect(requests[0]).toMatchObject({
      method: "DELETE",
      path: "/channels/c1/messages/edited-img",
    });
  });

  test("ignores bots, webhooks, direct messages, exempt roles and other servers", async () => {
    const { handle, calmlens } = setup({ exemptRoleIds: ["mods"], guildIds: ["g1"] });
    await handle(create({ content: "forbidden", author: { id: "b", bot: true } }));
    await handle(create({ content: "forbidden", webhook_id: "w" }));
    await handle(create({ content: "forbidden", guild_id: undefined }));
    await handle(create({ content: "forbidden", member: { roles: ["mods"] } }));
    await handle(create({ content: "forbidden", guild_id: "g2" }));
    expect(calmlens.calls).toHaveLength(0);
  });

  test("checks edits but not link-preview updates", async () => {
    const { handle, calmlens, requests } = setup();
    await handle({
      t: "MESSAGE_UPDATE",
      d: message({ content: "forbidden", edited_timestamp: null }),
    });
    expect(calmlens.calls).toHaveLength(0);

    await handle({
      t: "MESSAGE_UPDATE",
      d: message({ content: "forbidden", edited_timestamp: "2026-12-12T12:00:00Z" }),
    });
    expect(calmlens.callsTo("text.classify")[0]?.body).toMatchObject({ overwrite: true });
    expect(requests[0]?.method).toBe("DELETE");
  });

  test("waits out a rate limit and tries again once", async () => {
    const { handle, requests, sleeps } = setup({
      responses: [
        new Response(JSON.stringify({ retry_after: 1.5, global: false }), { status: 429 }),
      ],
    });
    await handle(create({ content: "forbidden" }));

    expect(sleeps).toEqual([1500]);
    expect(requests.filter((request) => request.method === "DELETE")).toHaveLength(2);
  });

  test("moderates only the chosen channels and the threads in them", async () => {
    const { handle, calmlens, requests } = setup({
      channelIds: ["c1"],
      channels: { t1: { type: 11, parent_id: "c1" }, t2: { type: 11, parent_id: "c2" } },
    });
    await handle(create({ id: "other", content: "forbidden", channel_id: "c2" }));
    await handle(create({ id: "other-thread", content: "forbidden", channel_id: "t2" }));
    expect(calmlens.calls).toHaveLength(0);

    await handle(create({ id: "in-thread", content: "forbidden", channel_id: "t1" }));
    expect(requests.map((request) => `${request.method} ${request.path}`)).toContain(
      "DELETE /channels/t1/messages/in-thread",
    );
  });

  test("reports each removal with its channel, thread and timeout", async () => {
    const removals: unknown[] = [];
    const { handle } = setup({
      timeoutSeconds: 60,
      channels: { t1: { type: 11, parent_id: "c1" } },
      onRemoved: ({ message, threadId, channelId, timedOutUntil, verdict }) => {
        removals.push({
          id: message.id,
          threadId,
          channelId,
          timedOutUntil,
          decision: verdict?.decision,
        });
      },
    });
    await handle(create({ id: "ok", content: "hello", channel_id: "t1" }));
    await handle(create({ id: "bad", content: "forbidden", channel_id: "t1" }));

    expect(removals).toEqual([
      {
        id: "bad",
        threadId: "t1",
        channelId: "c1",
        timedOutUntil: new Date(NOW + 60_000),
        decision: "blocked",
      },
    ]);
  });

  test("counts a message already deleted as removed", async () => {
    const removals: string[] = [];
    const { handle } = setup({
      responses: [new Response(JSON.stringify({ code: 10008 }), { status: 404 })],
      onRemoved: ({ message }) => {
        removals.push(message.id);
      },
    });
    await handle(create({ id: "gone", content: "forbidden" }));
    expect(removals).toEqual(["gone"]);
  });

  test("a later decision deletes the message, times its author out and reports it", async () => {
    const removals: unknown[] = [];
    const { handle, calmlens, requests } = setup({
      timeoutSeconds: 60,
      channels: { t1: { type: 11, parent_id: "c1" } },
      onRemoved: ({ message, threadId, channelId, timedOutUntil }) => {
        removals.push({ id: message.id, threadId, channelId, timedOutUntil });
      },
    });
    const later = {
      guildId: "g1",
      channelId: "t1",
      messageId: "m9",
      authorId: "u1",
      assetId: "ast_1",
    };

    expect(await handle.applyDecision({ ...later, decision: "allowed" })).toBe(false);
    expect(requests).toEqual([]);

    expect(await handle.applyDecision({ ...later, decision: "blocked" })).toBe(true);
    expect(calmlens.calls).toHaveLength(0);
    expect(
      requests
        .filter(({ method }) => method !== "GET")
        .map(({ method, path }) => `${method} ${path}`),
    ).toEqual([
      "DELETE /channels/t1/messages/m9",
      "PATCH /guilds/g1/members/u1",
      "POST /channels/log-channel/messages",
    ]);
    expect(removals).toEqual([
      { id: "m9", threadId: "t1", channelId: "c1", timedOutUntil: new Date(NOW + 60_000) },
    ]);
  });

  test("a later decision does nothing more about a message already gone", async () => {
    const removals: string[] = [];
    const { handle, requests } = setup({
      timeoutSeconds: 60,
      responses: [new Response(JSON.stringify({ code: 10008 }), { status: 404 })],
      onRemoved: ({ message }) => {
        removals.push(message.id);
      },
    });
    expect(
      await handle.applyDecision({
        guildId: "g1",
        channelId: "c1",
        messageId: "gone",
        authorId: "u1",
        assetId: "ast_1",
        decision: "blocked",
      }),
    ).toBe(false);
    expect(requests).toHaveLength(1);
    expect(removals).toEqual([]);
  });

  test("still records a removal whose author Discord won't let the bot time out", async () => {
    const removals: unknown[] = [];
    const { handle } = setup({
      timeoutSeconds: 60,
      responses: [new Response(null, { status: 204 }), new Response("{}", { status: 403 })],
      onRemoved: ({ message, timedOutUntil }) => {
        removals.push({ id: message.id, timedOutUntil });
      },
    });
    await handle(create({ id: "by-owner", content: "forbidden" }));
    expect(removals).toEqual([{ id: "by-owner", timedOutUntil: null }]);
  });
});
