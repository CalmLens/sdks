import { describe, expect, test } from "bun:test";
import { hmacSha256Hex, Moderator } from "@calmlens/chat-kit";
import {
  createMockApiKey,
  InMemoryMockDatabaseStorage,
  MockCalmLensServerClient,
} from "calmlens/testing";
import { createHandler } from "../src/handler.ts";
import { SendbirdApi } from "../src/SendbirdApi.ts";

const TOKEN = "master-token";
const NOW = 1_800_000_000_000;

interface SentRequest {
  method: string;
  url: string;
  headers: Headers;
  body: any;
}

const setup = ({ muteSeconds = 0 } = {}) => {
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
  const sendbird = new SendbirdApi({
    baseUrl: "https://api-app.sendbird.test/v3",
    apiToken: TOKEN,
    fetch: (async (input: string, init: RequestInit = {}) => {
      requests.push({
        method: init.method ?? "GET",
        url: String(input),
        headers: new Headers(init.headers),
        body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
      });
      if (String(input).startsWith("https://files.")) {
        return new Response("forbidden picture", { headers: { "Content-Type": "image/png" } });
      }
      return new Response("{}");
    }) as typeof fetch,
  });
  const handler = createHandler({
    config: { apiToken: TOKEN, muteSeconds },
    moderator: new Moderator({
      client: calmlens,
      externalIdPrefix: "sendbird:app:",
      settings: {
        timeoutMs: 5_000,
        failureMode: "open",
        removeDecisions: new Set(["blocked"]),
        contextMessages: 5,
        moderateImages: true,
      },
    }),
    sendbird,
    log: { warn: () => {}, error: () => {} },
    now: () => NOW,
  });
  return { calmlens, requests, handler };
};

const deliver = (event: unknown, token = TOKEN) => {
  const body = JSON.stringify(event);
  return new Request("http://integration.test/sendbird/webhook", {
    method: "POST",
    headers: { "x-sendbird-signature": hmacSha256Hex(token, body) },
    body,
  });
};

const textEvent = (text: string, overrides: Record<string, unknown> = {}) => ({
  category: "group_channel:message_send",
  type: "MESG",
  sender: { user_id: "alice" },
  channel: { channel_url: "sendbird_group_channel_1" },
  payload: { message_id: 101, message: text },
  ...overrides,
});

describe("Sendbird webhook", () => {
  test("deletes a message CalmLens blocks, and keeps one it allows", async () => {
    const { handler, requests } = setup();
    expect((await handler.fetch(deliver(textEvent("hello")))).status).toBe(200);
    await handler.fetch(
      deliver(textEvent("forbidden", { payload: { message_id: 102, message: "forbidden" } })),
    );
    await handler.idle();

    expect(requests.map((request) => `${request.method} ${request.url}`)).toEqual([
      "DELETE https://api-app.sendbird.test/v3/group_channels/sendbird_group_channel_1/messages/102?delete_files=true",
    ]);
    expect(requests[0]?.headers.get("api-token")).toBe(TOKEN);
  });

  test("mutes the author of a removed message when muting is on", async () => {
    const { handler, requests } = setup({ muteSeconds: 600 });
    await handler.fetch(
      deliver(
        textEvent("forbidden", {
          category: "open_channel:message_send",
          channel: { channel_url: "lobby" },
        }),
      ),
    );
    await handler.idle();

    const mute = requests.find((request) => request.url.endsWith("/mute"));
    expect(mute?.url).toBe("https://api-app.sendbird.test/v3/open_channels/lobby/mute");
    expect(mute?.body).toMatchObject({ user_id: "alice", seconds: 600 });
  });

  test("sends the author, thread and earlier messages to CalmLens", async () => {
    const { handler, calmlens } = setup();
    await handler.fetch(deliver(textEvent("first", { parent_message_id: 7 })));
    await handler.idle();
    await handler.fetch(
      deliver(
        textEvent("reply", {
          parent_message_id: 7,
          payload: { message_id: 102, message: "reply" },
        }),
      ),
    );
    await handler.idle();

    const [first, reply] = calmlens.callsTo("text.classify").map((call) => call.body as any);
    expect(first).toMatchObject({ authorId: "alice", externalId: "sendbird:app:101" });
    expect(reply.context.items).toHaveLength(1);
  });

  test("reads an image file and sends its bytes, without the API token on another host", async () => {
    const { handler, requests, calmlens } = setup();
    await handler.fetch(
      deliver({
        ...textEvent(""),
        type: "FILE",
        payload: {
          message_id: 103,
          url: "https://files.example-bucket.test/p.png",
          filename: "p.png",
          content_type: "image/png",
        },
      }),
    );
    await handler.idle();

    const download = requests.find((request) => request.url.startsWith("https://files."));
    expect(download?.headers.get("api-token")).toBeNull();
    expect(calmlens.callsTo("assets.create")).toHaveLength(2);
    expect(calmlens.callsTo("assets.completeBundle")).toHaveLength(1);
    expect(requests.some((request) => request.method === "DELETE")).toBe(true);
  });

  test("acts once on a webhook Sendbird sends again", async () => {
    const { handler, requests } = setup();
    await handler.fetch(deliver(textEvent("forbidden")));
    await handler.fetch(deliver(textEvent("forbidden")));
    await handler.idle();
    expect(requests.filter((request) => request.method === "DELETE")).toHaveLength(1);
  });

  test("refuses a webhook with a wrong signature", async () => {
    const { handler, calmlens } = setup();
    const response = await handler.fetch(deliver(textEvent("forbidden"), "secondary-token"));
    await handler.idle();
    expect(response.status).toBe(401);
    expect(calmlens.calls).toHaveLength(0);
  });
});
