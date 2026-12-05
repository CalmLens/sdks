import { describe, expect, test } from "bun:test";
import { CalmLensError, CalmLensServerClient } from "../src/server";
import { createMockApiKey, MockCalmLensServerClient } from "../src/testing";

const projectId = "proj_8fK2mQx7Lp4NvB3tRz9Y";

describe("assets.classify", () => {
  test("text convenience uses the same synchronous asset path", async () => {
    let request: { url: URL; body: unknown } | undefined;
    const client = new CalmLensServerClient({
      apiKey: "key",
      projectId,
      uploadFetch: async (url, init) => {
        request = { url: new URL(String(url)), body: JSON.parse(String(init?.body)) };
        return Response.json({
          id: "asset",
          upload: { status: "completed" },
          classification: { status: "completed", moderation: { decision: "allowed" } },
        });
      },
    });
    const asset = await client.text.classify({ text: "hello" });
    expect(asset.classification.moderation.decision).toBe("allowed");
    expect([...request!.url.searchParams]).toEqual([["wait", "true"]]);
    expect(request!.body).toEqual({
      name: "text",
      content: { plainText: "hello", type: "text/plain" },
    });
  });

  test("uploads the text synchronously as a JSON body, its fields never in the URL", async () => {
    const requests: Array<{ url: URL; init?: RequestInit }> = [];
    const uploadFetch: typeof fetch = async (input, init) => {
      requests.push({ url: new URL(String(input)), init });
      return Response.json({
        id: "asset-id",
        upload: { status: "completed" },
        classification: { status: "completed", moderation: { decision: "allowed" } },
      });
    };
    const client = new CalmLensServerClient({ apiKey: "test-api-key", projectId, uploadFetch });
    const context = { items: [{ assetId: "asset_e5Gm2Rk8XqT3wLp9VbN4" }] };

    const asset = await client.assets.classify({
      name: "text",
      externalId: "comment-42",
      authorId: "pupil-7",
      context,
      metadata: [{ id: "kind", value: "comment" }],
      content: { plainText: "Lovely photo!", type: "text/plain" },
    });

    expect(asset.classification.moderation.decision).toBe("allowed");
    expect(requests).toHaveLength(1);
    const [{ url, init }] = requests;
    const headers = new Headers(init?.headers);
    expect(url.pathname).toBe(`/v1/projects/${projectId}/assets`);
    expect([...url.searchParams]).toEqual([["wait", "true"]]);
    expect(headers.get("X-CalmLens-Upload")).toBeNull();
    expect(headers.get("Content-Type")).toBe("application/json");
    expect(headers.get("X-Api-Key")).toBe("test-api-key");
    expect(JSON.parse(String(init?.body))).toEqual({
      name: "text",
      externalId: "comment-42",
      authorId: "pupil-7",
      context,
      metadata: [{ id: "kind", value: "comment" }],
      content: { plainText: "Lovely photo!", type: "text/plain" },
    });
  });

  test("sends plain text without a type as text/plain, as the API defaults it", async () => {
    let body: unknown;
    const client = new CalmLensServerClient({
      apiKey: "test-api-key",
      projectId,
      uploadFetch: async (_input, init) => {
        body = JSON.parse(String(init?.body));
        return Response.json({
          id: "asset-id",
          upload: { status: "queued" },
          classification: { status: "queued", moderation: { decision: null } },
        });
      },
    });

    await client.assets.create({ name: "comment", content: { plainText: "Lovely photo!" } });

    expect(body).toEqual({
      name: "comment",
      content: { plainText: "Lovely photo!", type: "text/plain" },
    });
  });

  test("keeps the type given with plain text", async () => {
    let body: { content?: unknown } | undefined;
    const client = new CalmLensServerClient({
      apiKey: "test-api-key",
      projectId,
      uploadFetch: async (_input, init) => {
        body = JSON.parse(String(init?.body));
        return Response.json({
          id: "asset-id",
          upload: { status: "completed" },
          classification: { status: "completed", moderation: { decision: "allowed" } },
        });
      },
    });

    await client.assets.classify({
      name: "page",
      content: { plainText: "<p>Hi</p>", type: "text/html" },
    });

    expect(body?.content).toEqual({ plainText: "<p>Hi</p>", type: "text/html" });
  });

  test("uses a custom asset name when provided", async () => {
    let name: unknown = null;
    const client = new CalmLensServerClient({
      apiKey: "test-api-key",
      projectId,
      uploadFetch: async (_input, init) => {
        name = JSON.parse(String(init?.body)).name;
        return Response.json({
          id: "asset-id",
          upload: { status: "completed" },
          classification: { status: "completed", moderation: { decision: "allowed" } },
        });
      },
    });

    await client.assets.classify({
      name: "comment-42",
      content: { plainText: "hi", type: "text/plain" },
    });

    expect(name).toBe("comment-42");
  });

  test("leaves refusing empty text to the API", async () => {
    const sent: string[] = [];
    const client = new CalmLensServerClient({
      apiKey: "test-api-key",
      projectId,
      maxRetries: 0,
      uploadFetch: async (_url, init) => {
        sent.push(String(init?.body));
        return Response.json(
          {
            code: "validation/invalid-request",
            message: "content.plainText: Must contain text other than whitespace",
            details: {
              issues: [{ path: "content.plainText", code: "validation/invalid-format" }],
            },
          },
          { status: 400 },
        );
      },
    });

    const error = await client.assets
      .classify({ name: "text", content: { plainText: "   ", type: "text/plain" } })
      .catch((e) => e);

    expect(error).toBeInstanceOf(CalmLensError);
    expect(error.code).toBe("validation/invalid-request");
    expect(sent).toHaveLength(1);
    expect(JSON.parse(sent[0]!).content.plainText).toBe("   ");
  });

  test("is available on the mock client", async () => {
    const client = new MockCalmLensServerClient({
      apiKey: createMockApiKey(),
      projectId,
      mockOptions: { moderate: () => "blocked" },
    });

    const asset = await client.assets.classify({
      name: "text",
      externalId: "c-1",
      content: { plainText: "unsafe content", type: "text/plain" },
    });

    expect(asset.type).toBe("plaintext-document");
    expect(asset.classification.moderation.decision).toBe("blocked");
    expect(asset.externalId).toBe("c-1");
  });

  test("the mock client stores plain text without a type as a text document", async () => {
    const client = new MockCalmLensServerClient({ apiKey: createMockApiKey(), projectId });

    const asset = await client.assets.create({ name: "comment", content: { plainText: "Hello" } });

    expect(asset.type).toBe("plaintext-document");
  });
});
