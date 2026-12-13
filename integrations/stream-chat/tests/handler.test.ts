import { describe, expect, test } from "bun:test";
import { gzipSync } from "node:zlib";
import { hmacSha256Hex, Moderator } from "@calmlens/chat-kit";
import {
  createMockApiKey,
  InMemoryMockDatabaseStorage,
  MockCalmLensServerClient,
} from "calmlens/testing";
import { createHandler } from "../src/handler.ts";
import { StreamApi } from "../src/StreamApi.ts";

const SECRET = "stream-secret";
const BLOCKED_TEXT = "Not sent.";

interface StreamRequest {
  method: string;
  url: URL;
  headers: Headers;
  body: any;
}

const setup = ({ failureMode = "open" as "open" | "closed", flagUserId = "moderator" } = {}) => {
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
          if (parts.some((part) => part.classification.moderation.decision === "blocked")) {
            return "blocked";
          }
          return parts.some((part) => part.classification.moderation.decision === "limited")
            ? "limited"
            : "allowed";
        }
        const text = content.text ?? new TextDecoder().decode(content.bytes ?? new Uint8Array());
        if (text.includes("forbidden")) return "blocked";
        if (text.includes("borderline")) return "limited";
        return "allowed";
      },
    },
  });
  const streamRequests: StreamRequest[] = [];
  const stream = new StreamApi({
    apiKey: "stream-key",
    apiSecret: SECRET,
    baseUrl: "https://stream.test",
    fetch: (async (input: URL, init: RequestInit) => {
      streamRequests.push({
        method: init.method ?? "GET",
        url: new URL(input),
        headers: new Headers(init.headers),
        body: init.body ? JSON.parse(String(init.body)) : undefined,
      });
      return new Response(JSON.stringify({ item_id: "i1" }), { status: 201 });
    }) as typeof fetch,
  });
  const moderator = new Moderator({
    client: calmlens,
    externalIdPrefix: "stream:",
    settings: {
      timeoutMs: 1_000,
      failureMode,
      removeDecisions: new Set(["blocked", "purged", "age-restricted"]),
      contextMessages: 5,
      moderateImages: true,
    },
  });
  const handler = createHandler({
    config: {
      apiSecret: SECRET,
      blockedText: BLOCKED_TEXT,
      flagUserId,
      flagDecisions: new Set(["limited"]),
    },
    moderator,
    stream,
    log: { warn: () => {}, error: () => {} },
  });
  return { calmlens, streamRequests, handler };
};

const signed = (path: string, body: unknown, { gzip = false, secret = SECRET } = {}) => {
  const raw = new TextEncoder().encode(JSON.stringify(body));
  return new Request(`http://integration.test${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Signature": hmacSha256Hex(secret, raw),
      ...(gzip && { "Content-Encoding": "gzip" }),
    },
    body: gzip ? gzipSync(raw) : raw,
  });
};

const hook = (text: string, extra: Record<string, unknown> = {}) => ({
  message: { id: "msg-1", text, type: "regular", attachments: [], ...extra },
  user: { id: "alice" },
  channel: { cid: "messaging:general" },
});

describe("Before Message Send hook", () => {
  test("bounces a blocked message to its sender with the configured text", async () => {
    const { handler } = setup();
    const response = await handler.fetch(signed("/stream/before-message-send", hook("forbidden")));

    expect(response.status).toBe(200);
    const body = (await response.json()) as any;
    expect(body.message).toMatchObject({ type: "error", text: BLOCKED_TEXT });
    expect(body.message.calmlens.decision).toBe("blocked");
  });

  test("lets an allowed message through, marked with CalmLens's decision", async () => {
    const { handler, calmlens } = setup();
    const response = await handler.fetch(
      signed("/stream/before-message-send", hook("hi", { parent_id: "root-1" }), { gzip: true }),
    );

    const body = (await response.json()) as any;
    expect(body.message.type).toBeUndefined();
    expect(body.message.text).toBeUndefined();
    expect(body.message.calmlens).toMatchObject({ decision: "allowed", pendingReview: false });
    expect(calmlens.callsTo("text.classify")[0]?.body).toMatchObject({
      authorId: "alice",
      externalId: "stream:msg-1",
    });
  });

  test("checks image attachments by their URL", async () => {
    const { handler, calmlens } = setup();
    calmlens.serveUrl("https://cdn.stream.test/a.png", { content: "forbidden", type: "image/png" });
    const response = await handler.fetch(
      signed(
        "/stream/before-message-send",
        hook("", { attachments: [{ type: "image", image_url: "https://cdn.stream.test/a.png" }] }),
      ),
    );

    expect(((await response.json()) as any).message.type).toBe("error");
    const partUpload = calmlens
      .callsTo("assets.create")
      .find((call) => (call.body as { type?: string }).type !== "bundle");
    expect(JSON.stringify(partUpload?.body)).toContain("https://cdn.stream.test/a.png");
    expect(calmlens.callsTo("assets.completeBundle")).toHaveLength(1);
  });

  test("refuses a request with a wrong signature without checking it", async () => {
    const { handler, calmlens } = setup();
    const response = await handler.fetch(
      signed("/stream/before-message-send", hook("forbidden"), { secret: "wrong" }),
    );
    expect(response.status).toBe(401);
    expect(calmlens.calls).toHaveLength(0);
  });

  test("bounces messages when CalmLens fails and the failure mode is closed", async () => {
    const { handler, calmlens } = setup({ failureMode: "closed" });
    calmlens.failRequests("transport-error");
    const response = await handler.fetch(signed("/stream/before-message-send", hook("hi")));
    expect(((await response.json()) as any).message.type).toBe("error");
  });
});

describe("Webhook", () => {
  const event = (type: string, text: string) => ({
    type,
    cid: "messaging:general",
    message: { id: "msg-9", text, type: "regular", user: { id: "bob" } },
  });

  test("deletes an edit that CalmLens blocks", async () => {
    const { handler, streamRequests } = setup();
    const response = await handler.fetch(
      signed("/stream/webhook", event("message.updated", "now forbidden")),
    );
    expect(response.status).toBe(200);
    await handler.idle();

    expect(streamRequests).toHaveLength(1);
    const [request] = streamRequests;
    expect(request?.method).toBe("DELETE");
    expect(request?.url.pathname).toBe("/api/v2/chat/messages/msg-9");
    expect(request?.url.searchParams.get("api_key")).toBe("stream-key");
    expect(request?.headers.get("stream-auth-type")).toBe("jwt");
  });

  test("flags a delivered limited message for Stream's review queue", async () => {
    const { handler, streamRequests } = setup();
    await handler.fetch(signed("/stream/webhook", event("message.new", "borderline")));
    await handler.idle();

    expect(streamRequests).toHaveLength(1);
    expect(streamRequests[0]?.url.pathname).toBe("/api/v2/moderation/flag");
    expect(streamRequests[0]?.body).toMatchObject({
      entity_type: "stream:chat:v1:message",
      entity_id: "msg-9",
      entity_creator_id: "bob",
      user_id: "moderator",
    });
  });

  test("reuses the hook's decision for a new message rather than checking it again", async () => {
    const { handler, calmlens, streamRequests } = setup();
    await handler.fetch(signed("/stream/before-message-send", hook("hi", { id: "msg-9" })));
    await handler.fetch(signed("/stream/webhook", event("message.new", "hi")));
    await handler.idle();

    expect(calmlens.callsTo("assets.retrieveByExternalId")).toHaveLength(1);
    expect(streamRequests).toHaveLength(0);
  });

  test("leaves an allowed message alone and flags nothing without a flagging user", async () => {
    const { handler, streamRequests } = setup({ flagUserId: "" });
    await handler.fetch(signed("/stream/webhook", event("message.new", "borderline")));
    await handler.idle();
    expect(streamRequests).toHaveLength(0);
  });
});
