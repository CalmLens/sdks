import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { inspect } from "node:util";
import { renderErrorCodes } from "../scripts/generate-error-codes";
import { CalmLensAppClient } from "../src/app";
import {
  CalmLensApiError,
  CalmLensError,
  CalmLensInvalidArgumentError,
  CalmLensNotFoundError,
  CalmLensServerClient,
  CalmLensServerError,
  CalmLensTimeoutError,
  SDK_VERSION,
} from "../src/server";

const projectId = "project-1";
const apiKey = "sk_live_secret_value";

const recordingFetch = (respond: (request: Request) => Response | Promise<Response>) => {
  const requests: Request[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    requests.push(request);
    return respond(request);
  }) as typeof fetch;
  return { fetchImpl, requests };
};

describe("client identity and secrets", () => {
  test("sends a User-Agent and X-CalmLens-Client with the package version", async () => {
    const { fetchImpl, requests } = recordingFetch(() =>
      Response.json({
        id: "a",
        upload: { status: "completed" },
        classification: { status: "completed", moderation: { decision: "allowed" } },
      }),
    );
    const client = new CalmLensServerClient({ apiKey, projectId, fetch: fetchImpl });
    await client.assets.retrieve({ assetId: "a" });
    const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
    expect(SDK_VERSION).toBe(manifest.version);
    expect(requests[0]!.headers.get("user-agent")).toBe(
      `calmlens-js/${manifest.version} (bun/${Bun.version})`,
    );
    expect(requests[0]!.headers.get("x-calmlens-client")).toBe(`calmlens-js/${manifest.version}`);
  });

  test("keeps the API key out of inspect and JSON output", () => {
    const client = new CalmLensServerClient({ apiKey, projectId });
    expect(inspect(client, { depth: 10, showHidden: true })).not.toContain(apiKey);
    expect(JSON.stringify(client)).not.toContain(apiKey);
    expect(JSON.parse(JSON.stringify(client))).toMatchObject({ projectId });
  });

  test("rejects the removed requestBackend option with a clear code", () => {
    expect(
      () => new CalmLensServerClient({ apiKey, projectId, requestBackend: {} } as never),
    ).toThrow(expect.objectContaining({ code: "sdk/invalid-config" }));
  });
});

describe("browser guard", () => {
  const globals = globalThis as { window?: unknown; document?: unknown };
  afterEach(() => {
    delete globals.window;
    delete globals.document;
  });

  test("refuses to run with an API key in a web page unless explicitly allowed", async () => {
    globals.window = {};
    globals.document = {};
    expect(() => new CalmLensServerClient({ apiKey, projectId })).toThrow(
      expect.objectContaining({ code: "sdk/invalid-config" }),
    );
    const { fetchImpl, requests } = recordingFetch(() =>
      Response.json({
        id: "a",
        upload: { status: "completed" },
        classification: { status: "completed", moderation: { decision: "allowed" } },
      }),
    );
    const client = new CalmLensServerClient({
      apiKey,
      projectId,
      fetch: fetchImpl,
      dangerouslyAllowBrowser: true,
    });
    await client.assets.retrieve({ assetId: "a" });
    // A custom User-Agent would force a CORS preflight in browsers.
    expect(requests[0]!.headers.has("user-agent")).toBe(false);
    // The client header still names the SDK, which the API's CORS allows.
    expect(requests[0]!.headers.get("x-calmlens-client")).toBe(`calmlens-js/${SDK_VERSION}`);
  });
});

describe("CalmLensError", () => {
  test("instanceof recognises errors from another copy of the SDK by their brand", () => {
    const foreign = Object.defineProperty(
      new Error("from the CommonJS build"),
      Symbol.for("calmlens.sdk.CalmLensError"),
      { value: true },
    );
    expect(foreign instanceof CalmLensError).toBe(true);
    expect(CalmLensError.isCalmLensError(foreign)).toBe(true);
    expect(new Error("plain") instanceof CalmLensError).toBe(false);
    expect(CalmLensError.isCalmLensError({ code: "asset/not-found" })).toBe(false);
    // A kind's class recognises another copy's error of that kind, or of a kind beneath it.
    const foreignNotFound = Object.defineProperty(
      Object.assign(new Error("from the CommonJS build"), { kind: "not-found" }),
      Symbol.for("calmlens.sdk.CalmLensError"),
      { value: true },
    );
    expect(foreignNotFound instanceof CalmLensNotFoundError).toBe(true);
    expect(foreignNotFound instanceof CalmLensApiError).toBe(true);
    expect(foreignNotFound instanceof CalmLensTimeoutError).toBe(false);
    expect(foreign instanceof CalmLensNotFoundError).toBe(false);
  });

  test("errors are their kind's class, whoever creates them", async () => {
    const notFound = new CalmLensError("asset/not-found", { status: 404 });
    expect(notFound).toBeInstanceOf(CalmLensNotFoundError);
    expect(notFound).toBeInstanceOf(CalmLensApiError);
    expect(notFound.kind).toBe("not-found");
    expect(notFound.name).toBe("CalmLensNotFoundError");
    const descriptor = Object.getOwnPropertyDescriptor(CalmLensNotFoundError, "name");
    try {
      Object.defineProperty(CalmLensNotFoundError, "name", { value: "e", configurable: true });
      expect(new CalmLensError("asset/not-found", { status: 404 }).name).toBe(
        "CalmLensNotFoundError",
      );
    } finally {
      if (descriptor) Object.defineProperty(CalmLensNotFoundError, "name", descriptor);
    }
    expect(new CalmLensError("sdk/invalid-config").isKind("invalid-argument")).toBe(true);
    expect(new CalmLensError("upload/unsupported-type").kind).toBe("invalid-argument");
    expect(new CalmLensError("sdk/response-too-large", { status: 200 }).kind).toBe(
      "invalid-response",
    );
    expect(new CalmLensError("payment/required", { status: 402 }).kind).toBe("api");

    // A proxy's HTML error page is kept, cut to 4 KiB.
    const page = `<html>${"x".repeat(5000)}</html>`;
    const { fetchImpl } = recordingFetch(
      () => new Response(page, { status: 502, headers: { "content-type": "text/html" } }),
    );
    const client = new CalmLensServerClient({ apiKey, projectId, fetch: fetchImpl, maxRetries: 0 });
    const failure = await client.assets.retrieve({ assetId: "a" }).catch((error) => error);
    expect(failure).toBeInstanceOf(CalmLensServerError);
    expect(failure.body).toBe(page.slice(0, 4096));
  });

  test("the exported API error codes match shared/PublicErrorCodes", () => {
    const generated = readFileSync(
      new URL("../src/client/CalmLensErrorCodes.ts", import.meta.url),
      "utf8",
    );
    expect(generated).toBe(renderErrorCodes());
  });
});

describe("responses", () => {
  test("accepts asset statuses this SDK version does not know", async () => {
    const { fetchImpl } = recordingFetch(() =>
      Response.json({
        id: "a",
        content: { status: "archived", removalReason: null },
        upload: { status: "completed" },
        classification: {
          status: "paused",
          moderation: { decision: "escalated" },
        },
      }),
    );
    const client = new CalmLensServerClient({ apiKey, projectId, fetch: fetchImpl });
    const asset = await client.assets.create({
      name: "a.txt",
      content: { plainText: "hi", type: "text/plain" },
    });
    expect(asset.classification.status).toBe("paused");
    expect(asset.classification.moderation.decision).toBe("escalated");
    expect(asset.content.status).toBe("archived");
  });

  test("refuses response bodies larger than maxResponseBytes", async () => {
    const { fetchImpl } = recordingFetch(() =>
      Response.json({
        id: "a",
        name: "x".repeat(1000),
        upload: { status: "completed" },
        classification: { status: "completed", moderation: { decision: "allowed" } },
      }),
    );
    const client = new CalmLensServerClient({
      apiKey,
      projectId,
      fetch: fetchImpl,
      maxResponseBytes: 100,
    });
    await expect(client.assets.retrieve({ assetId: "a" })).rejects.toMatchObject({
      code: "sdk/response-too-large",
    });
  });

  test("lenses.ensure fails when the API returns fewer lenses than requested", async () => {
    const { fetchImpl } = recordingFetch(() => Response.json({ lenses: [] }));
    const client = new CalmLensServerClient({ apiKey, projectId, fetch: fetchImpl });
    await expect(
      client.lenses.ensure({
        lenses: [
          {
            identifier: "thumb",
            name: "Thumb",
            type: "image",
            active: true,
          },
        ],
      }),
    ).rejects.toMatchObject({ code: "sdk/invalid-response" });
  });
});

const pagedFetch = () => {
  const pages = [["a", "b"], ["c", "d"], ["e"]];
  return recordingFetch((request) => {
    const pageIndex = [null, "next-a", "next-b"].indexOf(
      new URL(request.url).searchParams.get("cursor"),
    );
    const items = pages[pageIndex]!.map((id) => ({
      id,
      classification: { moderation: { decision: "allowed" } },
    }));
    return Response.json(
      {
        items,
        hasMore: pageIndex < pages.length - 1,
        nextCursor: ["next-a", "next-b", null][pageIndex],
        pageSize: 2,
      },
      { headers: { "x-request-id": `req-page-${pageIndex}` } },
    );
  });
};

describe("pagination", () => {
  test("for await over assets.list and listChildren fetches every page", async () => {
    const { fetchImpl, requests } = pagedFetch();
    const client = new CalmLensServerClient({ apiKey, projectId, fetch: fetchImpl });

    const ids: string[] = [];
    for await (const asset of client.assets.list({
      pageSize: 2,
      filter: "classification.moderation.decision==allowed",
    })) {
      ids.push(asset.id);
    }
    expect(ids).toEqual(["a", "b", "c", "d", "e"]);
    const listUrls = requests.map((request) => new URL(request.url));
    expect(listUrls.map((url) => url.searchParams.get("cursor"))).toEqual([
      null,
      "next-a",
      "next-b",
    ]);
    expect(
      listUrls.every(
        (url) => url.searchParams.get("filter") === "classification.moderation.decision==allowed",
      ),
    ).toBe(true);

    const children: string[] = [];
    for await (const child of client.assets.listChildren({ assetId: "parent" })) {
      children.push(child.id);
    }
    expect(children).toEqual(["a", "b", "c", "d", "e"]);
    expect(new URL(requests[3]!.url).pathname).toBe("/v1/assets/parent/children");
  });

  test("an awaited page navigates with hasNextPage and getNextPage", async () => {
    const { fetchImpl, requests } = pagedFetch();
    const client = new CalmLensServerClient({ apiKey, projectId, fetch: fetchImpl });

    const first = await client.assets.list({ pageSize: 2 });
    expect(first.items.map((asset) => asset.id)).toEqual(["a", "b"]);
    expect(requests).toHaveLength(1);
    expect(first.hasNextPage()).toBe(true);
    const second = await first.getNextPage();
    expect(second.items.map((asset) => asset.id)).toEqual(["c", "d"]);
    expect(new URL(requests[1]!.url).searchParams.get("cursor")).toBe("next-a");
    const last = await second.getNextPage();
    expect(last.items.map((asset) => asset.id)).toEqual(["e"]);
    expect(last.hasNextPage()).toBe(false);
    expect(await last.getNextPage().catch((error) => error)).toMatchObject({
      code: "sdk/invalid-argument",
    });
    expect(requests).toHaveLength(3);

    // Iterating a page yields its items and every item after them.
    const fromSecond: string[] = [];
    for await (const asset of second) fromSecond.push(asset.id);
    expect(fromSecond).toEqual(["c", "d", "e"]);
  });

  test("autoPagingToArray stops fetching once it has limit items", async () => {
    const { fetchImpl, requests } = pagedFetch();
    const client = new CalmLensServerClient({ apiKey, projectId, fetch: fetchImpl });

    const assets = await client.assets.list({ pageSize: 2 }).autoPagingToArray({ limit: 3 });
    expect(assets.map((asset) => asset.id)).toEqual(["a", "b", "c"]);
    expect(requests).toHaveLength(2);

    for (const limit of [0, 10_001, 1.5, undefined]) {
      expect(
        await client.assets
          .list()
          .autoPagingToArray({ limit } as never)
          .catch((error) => error),
      ).toMatchObject({ code: "sdk/invalid-argument" });
    }
  });

  test("a list's options are checked before anything is sent", async () => {
    const { fetchImpl, requests } = pagedFetch();
    const client = new CalmLensServerClient({ apiKey, projectId, fetch: fetchImpl });
    const failure = await client.assets.listChildren({} as never).catch((error) => error);
    expect(failure).toMatchObject({ code: "sdk/invalid-argument" });
    expect(requests).toHaveLength(0);
  });

  test("events.list refuses types that aren't a list of event types before sending", async () => {
    const { fetchImpl, requests } = pagedFetch();
    const client = new CalmLensServerClient({ apiKey, projectId, fetch: fetchImpl });
    for (const types of ["asset.blocked,asset.allowed", [1]]) {
      const failure = await client.events.list({ types } as never).catch((error) => error);
      expect(failure).toMatchObject({ code: "sdk/invalid-argument" });
    }
    expect(requests).toHaveLength(0);
  });

  test("iteration stops with sdk/invalid-response when a cursor repeats", async () => {
    const { fetchImpl, requests } = recordingFetch(() =>
      Response.json({ items: [{ id: "a" }], hasMore: true, nextCursor: "same" }),
    );
    const client = new CalmLensServerClient({ apiKey, projectId, fetch: fetchImpl });
    const seen: string[] = [];
    const failure = await (async () => {
      for await (const folder of client.folders.list()) seen.push(folder.id);
    })().catch((error) => error);
    expect(failure).toMatchObject({ code: "sdk/invalid-response" });
    // The page that repeats the cursor is refused, not yielded.
    expect(seen).toEqual(["a"]);
    expect(requests).toHaveLength(2);
  });

  test("events.list follows the cursor until no more events are waiting", async () => {
    const feed: Record<string, { items: { id: string }[]; nextCursor: string; hasMore: boolean }> =
      {
        start: { items: [{ id: "e1" }], nextCursor: "c1", hasMore: true },
        c1: { items: [{ id: "e2" }], nextCursor: "c2", hasMore: false },
      };
    const { fetchImpl } = recordingFetch((request) =>
      Response.json(feed[new URL(request.url).searchParams.get("cursor")!]),
    );
    const client = new CalmLensServerClient({ apiKey, projectId, fetch: fetchImpl });
    const seen: string[] = [];
    for await (const event of client.events.list({ cursor: "start", pageSize: 100 })) {
      seen.push(event.id);
    }
    expect(seen).toEqual(["e1", "e2"]);

    let page = await client.events.list({ cursor: "start", pageSize: 100 });
    while (page.hasNextPage()) page = await page.getNextPage();
    expect(page.nextCursor).toBe("c2");
  });
});

describe("lastResponse", () => {
  test("results carry the response's status, request ID and headers, unenumerated", async () => {
    const { fetchImpl } = recordingFetch(() =>
      Response.json(
        { id: "fldr_1", name: "Uploads" },
        { status: 201, headers: { "x-request-id": "req_123", "x-extra": "yes" } },
      ),
    );
    const client = new CalmLensServerClient({ apiKey, projectId, fetch: fetchImpl });
    const folder = await client.folders.create({ name: "Uploads" });
    expect(folder.lastResponse.status).toBe(201);
    expect(folder.lastResponse.requestId).toBe("req_123");
    expect(folder.lastResponse.headers.get("x-extra")).toBe("yes");
    expect(Object.keys(folder)).toEqual(["id", "name"]);
    expect(JSON.parse(JSON.stringify(folder))).toEqual({ id: "fldr_1", name: "Uploads" });
  });

  test("each page carries its own response", async () => {
    const { fetchImpl } = pagedFetch();
    const client = new CalmLensServerClient({ apiKey, projectId, fetch: fetchImpl });
    const first = await client.assets.list({ pageSize: 2 });
    expect(first.lastResponse.requestId).toBe("req-page-0");
    expect((await first.getNextPage()).lastResponse.requestId).toBe("req-page-1");
  });

  test("an asset upload's result names the idempotency key it was sent with", async () => {
    const { fetchImpl, requests } = recordingFetch(() =>
      Response.json({
        id: "asset_1",
        upload: { status: "completed" },
        classification: { status: "queued", moderation: { decision: null } },
      }),
    );
    const client = new CalmLensServerClient({ apiKey, projectId, fetch: fetchImpl });
    const asset = await client.assets.create({ name: "a.png", url: "https://example.com/a.png" });
    expect(asset.lastResponse.idempotencyKey).toBe(
      requests[0]!.headers.get("idempotency-key") ?? undefined,
    );
    expect(asset.lastResponse.idempotencyKey).toMatch(/.+/);
  });
});

describe("deadlines for large transfers", () => {
  const delayedServer = (delayMs: number, body: () => BodyInit) =>
    Bun.serve({
      port: 0,
      fetch: async (request) => {
        await request.arrayBuffer();
        await Bun.sleep(delayMs);
        return new Response(body(), { headers: { "Content-Type": "application/json" } });
      },
    });

  test("binary uploads are not cut off by timeoutMs unless uploadTimeoutMs is set", async () => {
    const server = delayedServer(150, () =>
      JSON.stringify({
        id: "a",
        upload: { status: "completed" },
        classification: { status: "processing", moderation: { decision: null } },
      }),
    );
    try {
      const options = { apiKey, projectId, baseUrl: server.url.toString(), timeoutMs: 50 };
      const upload = {
        name: "a.pdf",
        content: { buffer: new Uint8Array([1, 2, 3]).buffer, type: "application/pdf" },
      };
      await expect(new CalmLensServerClient(options).assets.create(upload)).resolves.toMatchObject({
        id: "a",
      });
      await expect(
        new CalmLensServerClient({ ...options, uploadTimeoutMs: 50, maxRetries: 0 }).assets.create(
          upload,
        ),
      ).rejects.toMatchObject({ code: "sdk/timeout" });
    } finally {
      server.stop(true);
    }
  });

  test("a request the API holds for a decision waits past timeoutMs for its waitTimeout", async () => {
    const asset = {
      id: "asset_1",
      upload: { status: "completed" },
      classification: { status: "processing", moderation: { decision: null } },
    };
    const server = delayedServer(150, () => JSON.stringify(asset));
    try {
      const client = new CalmLensServerClient({
        apiKey,
        projectId,
        baseUrl: server.url.toString(),
        timeoutMs: 50,
        maxRetries: 0,
      });
      await expect(
        client.assets.retrieve({ assetId: "asset_1", waitFor: "decision", waitTimeoutMs: 1000 }),
      ).resolves.toMatchObject({ id: "asset_1" });
      await expect(client.assets.retrieve({ assetId: "asset_1" })).rejects.toMatchObject({
        code: "sdk/timeout",
      });
    } finally {
      server.stop(true);
    }
  });

  test("cdn.serve exposes served dimensions and writable headers while the body streams past the deadline", async () => {
    const server = Bun.serve({
      port: 0,
      fetch: () =>
        new Response(
          new ReadableStream({
            async start(controller) {
              controller.enqueue(new TextEncoder().encode("first,"));
              await Bun.sleep(150);
              controller.enqueue(new TextEncoder().encode("second"));
              controller.close();
            },
          }),
          {
            status: 206,
            headers: {
              "content-range": "bytes 0-11/12",
              "x-calmlens-asset-info": 'width=80, description="sample, width=42", height=60',
            },
          },
        ),
    });
    try {
      let upstream: Response | undefined;
      const client = new CalmLensServerClient({
        apiKey,
        projectId,
        cdnBaseUrl: server.url.toString(),
        cdnFetch: Object.assign(
          async (...args: Parameters<typeof fetch>) => {
            upstream = await fetch(...args);
            return upstream;
          },
          { preconnect: fetch.preconnect },
        ),
        timeoutMs: 50,
      });
      const response = await client.cdn.serve({ assetId: "a" });
      expect(response.status).toBe(206);
      expect(response.headers.get("content-range")).toBe("bytes 0-11/12");
      response.headers.set("cache-control", "private, no-store");
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(upstream?.headers.get("cache-control")).toBeNull();
      expect(response.url).toBe(client.cdn.getAssetUrl({ assetId: "a", resource: "rendered" }));
      const copy = response.clone();
      expect(copy.getAssetInfo()).toEqual({ width: 80, height: 60 });
      expect(response.getAssetInfo()).toEqual({ width: 80, height: 60 });
      for (const invalid of ["width=80", "width=0, height=60", "width=80, width=42, height=60"]) {
        response.headers.set("X-CalmLens-Asset-Info", invalid);
        expect(response.getAssetInfo()).toBeUndefined();
      }
      response.headers.delete("X-CalmLens-Asset-Info");
      expect(response.getAssetInfo()).toBeUndefined();
      expect(copy.url).toBe(response.url);
      expect(copy.headers.get("cache-control")).toBe("private, no-store");
      expect(await response.text()).toBe("first,second");
      expect(await copy.text()).toBe("first,second");
    } finally {
      server.stop(true);
    }
  });
});

describe("assets.waitForDecision", () => {
  test("app polling respects hidden decisions and does not send server options", async () => {
    const { fetchImpl, requests } = recordingFetch(() =>
      Response.json({
        id: "asset_1",
        upload: { status: "completed" },
        classification: {
          status: requests.length === 1 ? "processing" : "completed",
          failureReason: null,
        },
      }),
    );
    const app = new CalmLensAppClient({ uploaderId: "upl_1", fetch: fetchImpl });
    const result = await app.assets.waitForDecision({ assetId: "asset_1" });
    expect(result.classification.status).toBe("completed");
    expect(result.classification.moderation).toBeUndefined();
    expect(requests.map((r) => new URL(r.url).search)).toEqual(["", ""]);
    // @ts-expect-error Only the server can long-poll in a single request.
    await expect(
      app.assets.retrieve({ assetId: "asset_1", waitFor: "decision" }),
    ).rejects.toMatchObject({ code: "sdk/invalid-argument" });
  });
  test("millisecond holds convert exactly once and reject ambiguous or fractional seconds", async () => {
    const { fetchImpl, requests } = recordingFetch(() =>
      Response.json({
        id: "a",
        upload: { status: "completed" },
        classification: { status: "processing", moderation: { decision: null } },
      }),
    );
    const client = new CalmLensServerClient({ apiKey, projectId, fetch: fetchImpl });
    await client.assets.retrieve({ assetId: "a", waitFor: "decision", waitTimeoutMs: 12000 });
    expect(Object.fromEntries(new URL(requests[0]!.url).searchParams)).toEqual({
      waitFor: "decision",
      waitTimeout: "12",
    });
    for (const opts of [
      { waitTimeoutMs: 1201 },
      { waitTimeoutMs: 1000, waitTimeout: 1 },
      { waitTimeoutMs: 31000 },
    ])
      await expect(
        client.assets.retrieve({ assetId: "a", waitFor: "decision", ...opts }),
      ).rejects.toMatchObject({ code: "sdk/invalid-argument" });
    expect(requests).toHaveLength(1);
  });
  const assetResponse = (processing: string, moderation: string | null = null) =>
    Response.json({
      id: "asset-1",
      upload: { status: "completed" },
      classification: { status: processing, moderation: { decision: moderation } },
    });

  test("checks the asset until it has a decision, then returns the decided asset", async () => {
    const states: Array<[string, string | null]> = [
      ["processing", null],
      ["processing", null],
      ["completed", "age-restricted"],
    ];
    const { fetchImpl, requests } = recordingFetch(() => assetResponse(...states.shift()!));
    const client = new CalmLensServerClient({ apiKey, projectId, fetch: fetchImpl });
    const asset = await client.assets.waitForDecision({ assetId: "asset-1" });
    expect(asset).toMatchObject({
      id: "asset-1",
      classification: { moderation: { decision: "age-restricted" } },
    });
    expect(requests.map((request) => new URL(request.url).pathname)).toEqual([
      "/v1/assets/asset-1",
      "/v1/assets/asset-1",
      "/v1/assets/asset-1",
    ]);
  });

  test("returns an asset whose processing failed without waiting for a decision", async () => {
    const states: Array<[string, string | null]> = [
      ["processing", null],
      ["failed", null],
    ];
    const { fetchImpl, requests } = recordingFetch(() => assetResponse(...states.shift()!));
    const client = new CalmLensServerClient({ apiKey, projectId, fetch: fetchImpl });
    const asset = await client.assets.waitForDecision({ assetId: "asset-1" });
    expect(asset).toMatchObject({
      upload: { status: "completed" },
      classification: { status: "failed", moderation: { decision: null } },
    });
    expect(requests).toHaveLength(2);
  });

  test("keeps waiting while the asset is queued or processing, even once a reviewer decided it", async () => {
    const states: Array<[string, string | null]> = [
      ["queued", null],
      ["processing", "blocked"],
      ["completed", "blocked"],
    ];
    const { fetchImpl, requests } = recordingFetch(() => assetResponse(...states.shift()!));
    const client = new CalmLensServerClient({ apiKey, projectId, fetch: fetchImpl });
    const asset = await client.assets.waitForDecision({ assetId: "asset-1" });
    expect(asset).toMatchObject({
      classification: { status: "completed", moderation: { decision: "blocked" } },
    });
    expect(requests).toHaveLength(3);
  });

  test("rejects with sdk/timeout and the last status when no decision arrives in time", async () => {
    const { fetchImpl } = recordingFetch(() => assetResponse("processing"));
    const client = new CalmLensServerClient({ apiKey, projectId, fetch: fetchImpl });
    const error = await client.assets
      .waitForDecision({ assetId: "asset-1", timeoutMs: 0 })
      .catch((caught: CalmLensError) => caught);
    expect(error).toMatchObject({
      code: "sdk/timeout",
      details: {
        assetId: "asset-1",
        classificationStatus: "processing",
        moderationDecision: null,
      },
    });
  });

  test("stops waiting with sdk/cancelled when the signal aborts", async () => {
    const { fetchImpl, requests } = recordingFetch(() => assetResponse("processing"));
    const client = new CalmLensServerClient({ apiKey, projectId, fetch: fetchImpl });
    const controller = new AbortController();
    const waiting = client.assets
      .waitForDecision({ assetId: "asset-1", signal: controller.signal })
      .catch((caught: CalmLensError) => caught);
    await Bun.sleep(50);
    controller.abort();
    await expect(waiting).resolves.toMatchObject({ code: "sdk/cancelled" });
    expect(requests).toHaveLength(1);
  });

  test("rejects missing upload payload data with CalmLensInvalidArgumentError (sdk/invalid-argument)", async () => {
    const { fetchImpl } = recordingFetch(() => Response.json({}));
    const client = new CalmLensServerClient({ apiKey, projectId, fetch: fetchImpl });
    const error = await client.assets
      .create({
        name: "empty.png",
        content: { type: "image/png" } as never,
      })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(CalmLensInvalidArgumentError);
    expect(error).toMatchObject({ code: "sdk/invalid-argument" });
  });
});
