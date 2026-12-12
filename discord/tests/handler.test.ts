import { describe, expect, test } from "bun:test";
import { Moderator } from "@calmlens/chat-kit";
import { createMockApiKey, MockCalmLensServerClient } from "calmlens/testing";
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
  exemptRoleIds = [] as string[],
  guildIds = [] as string[],
  responses = [] as Response[],
} = {}) => {
  const calmlens = new MockCalmLensServerClient({
    apiKey: createMockApiKey(),
    mockOptions: {
      moderate: ({ content }) => {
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
      return responses.shift() ?? new Response(null, { status: 204 });
    }) as typeof fetch,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  });
  const handle = createDispatchHandler({
    config: {
      timeoutSeconds,
      logChannelId: "log-channel",
      guildIds: new Set(guildIds),
      exemptRoleIds: new Set(exemptRoleIds),
    },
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
  test("deletes a blocked message and reports it, leaving allowed ones", async () => {
    const { handle, requests } = setup();
    await handle(create({ id: "ok" }));
    await handle(create({ id: "bad", content: "forbidden" }));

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

  test("checks image attachments by their URL and sends the message link", async () => {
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

    const uploads = calmlens.callsTo("assets.classify");
    expect(uploads).toHaveLength(1);
    expect(JSON.stringify(uploads[0]?.body)).toContain("https://discord.com/channels/g1/c1/m1");
    expect(requests[0]?.method).toBe("DELETE");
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
});
