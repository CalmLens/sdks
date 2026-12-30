import { describe, expect, test } from "bun:test";
import {
  createMockApiKey,
  InMemoryMockDatabaseStorage,
  MockCalmLensServerClient,
  mockDecision,
} from "calmlens/testing";
import { type ChatMessage, type Decision, type ModerationClient, Moderator } from "../src/index.ts";
import type { ModeratorOptions } from "../src/Moderator.ts";

const BLOCKED_WORD = "forbidden";
const STRICTNESS: readonly Decision[] = [
  "allowed",
  "limited",
  "age-restricted",
  "blocked",
  "purged",
];

const mockClient = ({ completeProcessing = true }: { completeProcessing?: boolean } = {}) => {
  const databaseStorage = new InMemoryMockDatabaseStorage();
  return new MockCalmLensServerClient({
    apiKey: createMockApiKey(),
    mockOptions: {
      databaseStorage,
      completeProcessing,
      moderate: async ({ asset, content }) => {
        if (asset.type === "bundle") {
          const subAssets = (await databaseStorage.listAssets(asset.projectId)).filter(
            (subAsset) => subAsset.parentId === asset.id,
          );
          const decisions = subAssets.map(
            (subAsset) => subAsset.classification.moderation.decision,
          );
          if (decisions.some((decision) => decision === null)) return "pending";
          const strictest = decisions.reduce<Decision>((worst, next) => {
            const candidate = next as Decision;
            return STRICTNESS.indexOf(candidate) > STRICTNESS.indexOf(worst) ? candidate : worst;
          }, "allowed");
          const decision = mockDecision(strictest);
          if (
            subAssets.some((subAsset) => subAsset.classification.moderation.pendingReview !== null)
          ) {
            decision.pendingReview("sampled");
          }
          return decision;
        }
        const text = content.text ?? new TextDecoder().decode(content.bytes ?? new Uint8Array());
        if (text.includes("review")) return mockDecision("allowed").pendingReview("sampled");
        if (text.includes(BLOCKED_WORD)) return "blocked";
        if (text.includes("limit")) return "limited";
        return "allowed";
      },
    },
  });
};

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

  test("sends text-only messages directly with text.classify and no bundle or extra wait", async () => {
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
    expect(client.callsTo("assets.create")).toHaveLength(0);
    expect(client.callsTo("assets.completeBundle")).toHaveLength(0);
    expect(client.callsTo("assets.waitForDecision")).toHaveLength(0);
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

  test("bundles text and images (by URL or bytes) under one bundle decision", async () => {
    const client = mockClient();
    client.serveUrl("https://cdn.example/cat.png", { content: "a cat", type: "image/png" });
    const verdict = await moderator(client).moderate(
      message({
        id: "m1",
        authorId: "u-7",
        url: "https://chat.example/m/m1",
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

    expect(verdict).toMatchObject({ action: "remove", reason: "decision", decision: "blocked" });
    expect(verdict.assetIds).toHaveLength(1);
    const bundleId = verdict.assetIds[0]!;
    expect(client.callsTo("text.classify")).toHaveLength(0);
    expect(client.callsTo("assets.classify")).toHaveLength(0);

    const bundle = await client.assets.retrieve({ assetId: bundleId });
    expect(bundle).toMatchObject({
      type: "bundle",
      externalId: "test:m1",
      externalUrl: "https://chat.example/m/m1",
      authorId: "u-7",
      bundle: { status: "completed" },
    });
    const children = await client.assets.listChildren({ assetId: bundleId });
    expect(children.items).toHaveLength(3);
    expect(children.items.map((subAsset) => subAsset.name).sort()).toEqual([
      "cat.png",
      "secret.png",
      "text",
    ]);
    expect(client.callsTo("assets.completeBundle")).toHaveLength(1);
    expect(client.callsTo("assets.waitForDecision").length).toBeGreaterThanOrEqual(1);
  });

  test("bundles image-only messages with no text sub-asset", async () => {
    const client = mockClient();
    client.serveUrl("https://cdn.example/cat.png", { content: "a cat", type: "image/png" });
    const verdict = await moderator(client).moderate(
      message({
        id: "img-only",
        text: "   ",
        images: [{ id: "a1", name: "cat.png", url: "https://cdn.example/cat.png" }],
      }),
    );

    expect(verdict).toMatchObject({ action: "deliver", reason: "decision", decision: "allowed" });
    expect(verdict.assetIds).toHaveLength(1);
    expect(client.callsTo("text.classify")).toHaveLength(0);
    expect(client.callsTo("assets.classify")).toHaveLength(0);
    expect(client.callsTo("assets.completeBundle")).toHaveLength(1);
    const children = await client.assets.listChildren({ assetId: verdict.assetIds[0]! });
    expect(children.items.map((subAsset) => subAsset.name)).toEqual(["cat.png"]);
  });

  test("remembers a delivered bundle's text sub-asset as context for later messages", async () => {
    const client = mockClient();
    client.serveUrl("https://cdn.example/cat.png", { content: "a cat", type: "image/png" });
    const chat = moderator(client);

    const bundled = await chat.moderate(
      message({
        id: "m1",
        text: "look at this cat",
        images: [{ id: "a1", name: "cat.png", url: "https://cdn.example/cat.png" }],
      }),
    );
    const children = await client.assets.listChildren({ assetId: bundled.assetIds[0]! });
    const textSubAsset = children.items.find((subAsset) => subAsset.type === "plaintext-document");
    expect(textSubAsset).toBeDefined();

    await chat.moderate(message({ id: "m2", text: "cute" }));
    const [reply] = client.callsTo("text.classify");
    expect((reply?.body as Record<string, any> | undefined)?.context).toEqual({
      items: [{ assetId: textSubAsset!.id }],
    });
  });

  test("propagates pendingReview from a bundle decision", async () => {
    const client = mockClient();
    client.serveUrl("https://cdn.example/review.png", { content: "review me", type: "image/png" });
    const verdict = await moderator(client).moderate(
      message({
        id: "rev",
        text: "check",
        images: [{ id: "a1", name: "review.png", url: "https://cdn.example/review.png" }],
      }),
    );

    expect(verdict).toMatchObject({
      action: "deliver",
      reason: "decision",
      decision: "allowed",
      pendingReview: true,
    });
  });

  test("reuses a bundled message on duplicate delivery and moderates edits as a new bundle", async () => {
    const client = mockClient();
    client.serveUrl("https://cdn.example/cat.png", { content: "a cat", type: "image/png" });
    const chat = moderator(client);

    const first = await chat.moderate(
      message({
        id: "m-edit",
        text: "hello",
        images: [{ id: "a1", name: "cat.png", url: "https://cdn.example/cat.png" }],
      }),
    );
    expect(first).toMatchObject({ action: "deliver", decision: "allowed" });

    let cancelled = false;
    const data = new ReadableStream<Uint8Array>({
      cancel() {
        cancelled = true;
      },
    });
    const duplicate = await chat.moderate(
      message({
        id: "m-edit",
        text: "hello",
        images: [{ id: "a1", name: "cat.png", load: async () => ({ data, type: "image/png" }) }],
      }),
    );
    expect(cancelled).toBe(true);
    expect(duplicate.assetIds).toEqual(first.assetIds);
    expect(client.callsTo("assets.retrieveByExternalId")).toHaveLength(1);
    expect(client.callsTo("assets.completeBundle")).toHaveLength(1);

    const edited = await chat.moderate(
      message({
        id: "m-edit",
        text: BLOCKED_WORD,
        edited: true,
        images: [{ id: "a1", name: "cat.png", url: "https://cdn.example/cat.png" }],
      }),
    );
    expect(edited).toMatchObject({ action: "remove", reason: "decision", decision: "blocked" });
    expect(edited.assetIds).not.toEqual(first.assetIds);
  });

  test("cancels a private download if a second attachment fails before bundle creation", async () => {
    let cancelled = false;
    const data = new ReadableStream<Uint8Array>({
      cancel() {
        cancelled = true;
      },
    });
    const client = mockClient();
    const verdict = await moderator(client, { failureMode: "closed" }).moderate(
      message({
        id: "bad-load",
        text: "hi",
        images: [
          { id: "a0", name: "first.png", load: async () => ({ data, type: "image/png" }) },
          {
            id: "a1",
            name: "broken.png",
            load: async () => {
              throw new Error("download failed");
            },
          },
        ],
      }),
    );

    expect(verdict).toMatchObject({ action: "remove", reason: "failure" });
    expect(client.callsTo("assets.create")).toHaveLength(0);
    expect(cancelled).toBe(true);
  });

  test("never completes a bundle when a private download breaks mid-stream", async () => {
    const client = mockClient();
    const data = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([42]));
      },
      pull(controller) {
        controller.error(new Error("connection lost"));
      },
    });
    const verdict = await moderator(client, { failureMode: "closed" }).moderate(
      message({
        images: [{ id: "a", name: "broken.png", load: async () => ({ data, type: "image/png" }) }],
      }),
    );
    expect(verdict).toMatchObject({ action: "remove", reason: "failure" });
    expect(client.callsTo("assets.completeBundle")).toHaveLength(0);
  });

  test("streams large private images across part boundaries", async () => {
    const client = mockClient();
    const chunk = new Uint8Array(10 * 1024 * 1024 - 2);
    const tail = new TextEncoder().encode(BLOCKED_WORD);
    const sizeInBytes = chunk.length + tail.length;
    const data = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(chunk);
        controller.enqueue(tail);
        controller.close();
      },
    });
    const verdict = await moderator(client).moderate(
      message({
        text: "",
        images: [
          {
            id: "a",
            name: "large.png",
            load: async () => ({ data, sizeInBytes, type: "image/png" }),
          },
        ],
      }),
    );
    expect(client.callsTo("assets.uploadPart")).toHaveLength(1);
    expect(verdict).toMatchObject({ action: "remove", decision: "blocked" });
  });

  test("skips images when image moderation is off", async () => {
    const client = mockClient();
    const verdict = await moderator(client, { moderateImages: false }).moderate(
      message({ text: "", images: [{ id: "a", name: "a.png", url: "https://cdn.example/a.png" }] }),
    );
    expect(verdict).toMatchObject({ action: "deliver", reason: "empty" });
    expect(client.calls).toHaveLength(0);
  });

  test("removes a suspended author's message whatever its decision, including bundles", async () => {
    const client = mockClient();
    client.serveUrl("https://cdn.example/cat.png", { content: "a cat", type: "image/png" });
    const chat = moderator(client);
    await chat.moderate(message({ id: "1", authorId: "troll" }));
    const until = Date.now() + 3_600_000;
    await client.authors.update({ authorId: "troll", status: "suspended", statusUntil: until });

    const textVerdict = await chat.moderate(message({ id: "2", authorId: "troll", text: "hi" }));
    expect(textVerdict).toMatchObject({
      action: "remove",
      reason: "author",
      decision: "allowed",
      author: { status: "suspended", statusUntil: until },
    });

    const bundleVerdict = await chat.moderate(
      message({
        id: "3",
        authorId: "troll",
        text: "hi",
        images: [{ id: "a1", name: "cat.png", url: "https://cdn.example/cat.png" }],
      }),
    );
    expect(bundleVerdict).toMatchObject({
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

  test("handles a bundle whose decision times out according to failureMode", async () => {
    const client = mockClient({ completeProcessing: false });
    client.serveUrl("https://cdn.example/cat.png", { content: "a cat", type: "image/png" });

    const open = await moderator(client, { failureMode: "open", timeoutMs: 200 }).moderate(
      message({
        id: "slow-1",
        images: [{ id: "a1", name: "cat.png", url: "https://cdn.example/cat.png" }],
      }),
    );
    const closed = await moderator(client, { failureMode: "closed", timeoutMs: 200 }).moderate(
      message({
        id: "slow-2",
        images: [{ id: "a1", name: "cat.png", url: "https://cdn.example/cat.png" }],
      }),
    );

    expect(open).toMatchObject({ action: "deliver", reason: "failure" });
    expect((open.error as { code?: string }).code).toBe("sdk/timeout");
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
      assets: {
        create: hanging,
        completeBundle: hanging,
        waitForDecision: hanging,
        retrieveByExternalId: hanging,
      },
    } as unknown as ModerationClient;

    const started = performance.now();
    const verdict = await moderator(client, { timeoutMs: 150, failureMode: "closed" }).moderate(
      message(),
    );

    expect(verdict).toMatchObject({ action: "remove", reason: "failure" });
    expect(performance.now() - started).toBeLessThan(2_000);
  });
});
