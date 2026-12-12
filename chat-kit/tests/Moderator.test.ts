import { describe, expect, test } from "bun:test";
import { createMockApiKey, MockCalmLensServerClient } from "calmlens/testing";
import { type ChatMessage, type ModerationClient, Moderator } from "../src/index.ts";
import type { ModeratorOptions } from "../src/Moderator.ts";

const BLOCKED_WORD = "forbidden";

const mockClient = () =>
  new MockCalmLensServerClient({
    apiKey: createMockApiKey(),
    mockOptions: {
      moderate: ({ content }) => {
        const text = content.text ?? new TextDecoder().decode(content.bytes ?? new Uint8Array());
        if (text.includes(BLOCKED_WORD)) return "blocked";
        if (text.includes("limit")) return "limited";
        return "allowed";
      },
    },
  });

const settings: ModeratorOptions["settings"] = {
  timeoutMs: 2_000,
  failureMode: "open",
  removeDecisions: new Set(["blocked", "purged", "age-restricted"]),
  contextMessages: 2,
  moderateImages: true,
};

const message = (overrides: Partial<ChatMessage> = {}): ChatMessage => ({
  id: "m1",
  conversationId: "channel-1",
  authorId: "user-1",
  text: "hello",
  images: [],
  ...overrides,
});

const moderator = (
  client: ModerationClient,
  overrides: Partial<ModeratorOptions["settings"]> = {},
) => new Moderator({ client, settings: { ...settings, ...overrides }, externalIdPrefix: "test:" });

describe("Moderator", () => {
  test("removes a message whose decision is on the remove list and delivers others", async () => {
    const client = mockClient();
    const chat = moderator(client);

    const blocked = await chat.moderate(message({ id: "m1", text: `a ${BLOCKED_WORD} word` }));
    const limited = await chat.moderate(message({ id: "m2", text: "limit this" }));

    expect(blocked).toMatchObject({ action: "remove", reason: "decision", decision: "blocked" });
    expect(limited).toMatchObject({ action: "deliver", reason: "decision", decision: "limited" });
    const removedLimited = await moderator(client, {
      removeDecisions: new Set(["limited"]),
    }).moderate(message({ id: "m3", text: "limit again" }));
    expect(removedLimited.action).toBe("remove");
  });

  test("sends the author, external ID, message URL and kept text with each message", async () => {
    const client = mockClient();
    await moderator(client).moderate(
      message({ id: "42", authorId: "u-9", url: "https://chat.example/m/42" }),
    );

    const [call] = client.callsTo("text.classify");
    expect(call?.body).toMatchObject({
      authorId: "u-9",
      externalId: "test:42",
      externalUrl: "https://chat.example/m/42",
      processingOptions: { retainContent: true },
    });
  });

  test("sends a conversation's earlier delivered messages as context, most recent last", async () => {
    const client = mockClient();
    const chat = moderator(client);

    const first = await chat.moderate(message({ id: "1", text: "one" }));
    await chat.moderate(message({ id: "2", text: `two ${BLOCKED_WORD}` }));
    const third = await chat.moderate(message({ id: "3", text: "three" }));
    await chat.moderate(message({ id: "x", conversationId: "channel-2", text: "elsewhere" }));
    const fourth = await chat.moderate(message({ id: "4", text: "four" }));
    await chat.moderate(message({ id: "5", text: "five" }));

    const bodies = client.callsTo("text.classify").map((call) => call.body as Record<string, any>);
    expect(bodies[0]?.context).toBeUndefined();
    // The removed message isn't context; the other channel's message never is.
    expect(bodies[2]?.context).toEqual({ items: [{ assetId: first.assetIds[0] }] });
    expect(bodies[3]?.context).toBeUndefined();
    // Two messages at most, oldest first.
    expect(bodies[5]?.context).toEqual({
      items: [{ assetId: third.assetIds[0] }, { assetId: fourth.assetIds[0] }],
    });
  });

  test("sends no context and keeps no text when context is off", async () => {
    const client = mockClient();
    const chat = moderator(client, { contextMessages: 0 });
    await chat.moderate(message({ id: "1" }));
    await chat.moderate(message({ id: "2" }));

    const bodies = client.callsTo("text.classify").map((call) => call.body as Record<string, any>);
    expect(bodies[1]?.context).toBeUndefined();
    expect(bodies[1]?.processingOptions).toBeUndefined();
  });

  test("checks images by URL or by their bytes, and takes the strictest decision", async () => {
    const client = mockClient();
    client.serveUrl("https://cdn.example/cat.png", { content: "a cat", type: "image/png" });
    const verdict = await moderator(client).moderate(
      message({
        text: "look",
        images: [
          { id: "a1", name: "cat.png", url: "https://cdn.example/cat.png" },
          {
            id: "a2",
            name: "secret.png",
            load: async () => ({ data: new TextEncoder().encode(BLOCKED_WORD), type: "image/png" }),
          },
        ],
      }),
    );

    expect(verdict).toMatchObject({ action: "remove", decision: "blocked" });
    expect(verdict.assetIds).toHaveLength(3);
    const uploads = client
      .callsTo("assets.classify")
      .map((call) => call.body as Record<string, any>);
    expect(uploads.map((body) => body.externalId ?? body.options?.externalId).sort()).toEqual([
      "test:m1:a1",
      "test:m1:a2",
    ]);
  });

  test("skips images when image moderation is off", async () => {
    const client = mockClient();
    const verdict = await moderator(client, { moderateImages: false }).moderate(
      message({ text: "", images: [{ id: "a", name: "a.png", url: "https://cdn.example/a.png" }] }),
    );
    expect(verdict).toMatchObject({ action: "deliver", reason: "empty" });
    expect(client.calls).toHaveLength(0);
  });

  test("removes a suspended author's message whatever its decision", async () => {
    const client = mockClient();
    // The API answers an upload with its author's status; the SDK's mock leaves it out, so this
    // adds it from the mock's author record.
    const withAuthor: ModerationClient = {
      text: {
        classify: async (options, requestOptions) => {
          const asset = await client.text.classify(options, requestOptions);
          const author = await client.authors.retrieve({ authorId: options.authorId ?? "" });
          return { ...asset, author: { status: author.status, statusUntil: author.statusUntil } };
        },
      },
      assets: client.assets,
    };
    const chat = moderator(withAuthor);
    await chat.moderate(message({ id: "1", authorId: "troll" }));
    const until = Date.now() + 3_600_000;
    await client.authors.update({ authorId: "troll", status: "suspended", statusUntil: until });

    const verdict = await chat.moderate(message({ id: "2", authorId: "troll", text: "hi" }));

    expect(verdict).toMatchObject({
      action: "remove",
      reason: "author",
      decision: "allowed",
      author: { status: "suspended", statusUntil: until },
    });
  });

  test("reuses the decision of a message checked before rather than failing", async () => {
    const client = mockClient();
    const chat = moderator(client);
    const first = await chat.moderate(message({ id: "7", text: `${BLOCKED_WORD}!` }));
    const again = await chat.moderate(message({ id: "7", text: `${BLOCKED_WORD}!` }));

    expect(again).toMatchObject({ action: "remove", decision: "blocked" });
    expect(again.assetIds).toEqual(first.assetIds);
  });

  test("delivers on failure when failing open and removes when failing closed", async () => {
    const client = mockClient();
    client.failRequests("transport-error");

    const open = await moderator(client, { failureMode: "open" }).moderate(message({ id: "1" }));
    const closed = await moderator(client, { failureMode: "closed" }).moderate(
      message({ id: "2" }),
    );

    expect(open).toMatchObject({ action: "deliver", reason: "failure" });
    expect((open.error as { code?: string }).code).toBe("sdk/transport-error");
    expect(closed).toMatchObject({ action: "remove", reason: "failure" });
  });

  test("gives up when the checks run past the timeout", async () => {
    // Never answers until the call's signal is aborted.
    const hanging = (_options: unknown, requestOptions?: { signal?: AbortSignal }) =>
      new Promise<never>((_, reject) => {
        requestOptions?.signal?.addEventListener("abort", () =>
          reject(requestOptions.signal?.reason),
        );
      });
    const client = {
      text: { classify: hanging },
      assets: { classify: hanging, retrieveByExternalId: hanging },
    } as unknown as ModerationClient;

    const started = performance.now();
    const verdict = await moderator(client, { timeoutMs: 150, failureMode: "closed" }).moderate(
      message(),
    );

    expect(verdict).toMatchObject({ action: "remove", reason: "failure" });
    expect(performance.now() - started).toBeLessThan(2_000);
  });
});
