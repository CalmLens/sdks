import { describe, expect, it, mock } from "bun:test";
import { CalmLensAppClient, type CalmLensError } from "../src/app";

const PRESET_ID = "upl_4Lk8Qw2Xm9Rt5Vb3Nc7P";
const API_KEY = "clsk_use_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHabcdef";

interface Sent {
  method: string;
  path: string;
  apiKey: string | null;
  authorization: string | null;
  upload: string | null;
}

const createPresetClient = (token?: string | (() => string | Promise<string>)) => {
  const sent: Sent[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    sent.push({
      method: request.method,
      path: `${url.pathname}`,
      apiKey: request.headers.get("x-api-key"),
      authorization: request.headers.get("authorization"),
      upload: request.headers.get("x-calmlens-upload"),
    });
    const assetId = url.pathname.match(/assets\/([^/]+)/)?.[1];
    return Response.json({
      id: assetId ?? "asset-1",
      name: "photo.png",
      uploaderId: PRESET_ID,
      createdAt: 1,
      upload: { status: "completed", partsReceived: null },
      classification: { status: "processing", failureReason: null },
    });
  };
  const client = new CalmLensAppClient({
    uploaderId: PRESET_ID,
    token,
    fetch: fetchImpl,
    uploadFetch: fetchImpl,
  });
  return { client, sent };
};

const errorCode = async (run: () => unknown) => {
  try {
    await run();
    return undefined;
  } catch (error) {
    return (error as CalmLensError).code;
  }
};

// Every multipart part but the last must be at least 5 MiB.
const FIRST_PART_BYTES = 5 * 1024 * 1024;
const image = { data: new Blob([new Uint8Array([1, 2, 3])]), type: "image/png" };

describe("CalmLensAppClient", () => {
  it("upload through the preset with a fresh token per upload and no API key", async () => {
    let issued = 0;
    const { client, sent } = createPresetClient(() => `clct_token-${++issued}`);
    await client.assets.create({ name: "a.png", content: image });
    await client.assets.classify({ name: "b.png", content: image });

    expect(sent.map(({ method, path, upload }) => `${method} ${path} ${upload}`)).toEqual([
      `POST /v1/uploaders/${PRESET_ID}/assets content`,
      `POST /v1/uploaders/${PRESET_ID}/assets content`,
    ]);
    expect(sent.map(({ authorization }) => authorization)).toEqual([
      "Bearer clct_token-1",
      "Bearer clct_token-2",
    ]);
    expect(sent.every(({ apiKey }) => apiKey === null)).toBe(true);
  });

  it("continue and check an upload with the token that started it", async () => {
    let issued = 0;
    const { client, sent } = createPresetClient(async () => `clct_token-${++issued}`);
    const started = await client.assets.create({
      name: "video.mp4",
      part: {
        data: new Blob([new Uint8Array(FIRST_PART_BYTES)]),
        type: "video/mp4",
        partNumber: 1,
      },
      totalSizeInBytes: FIRST_PART_BYTES + 8,
    });
    await client.assets.uploadPart({
      assetId: started.id,
      part: {
        data: new Blob([new Uint8Array(8)]),
        type: "video/mp4",
        partNumber: 2,
        isFinal: true,
      },
    });
    await client.assets.retrieve({ assetId: started.id });

    expect(sent.map(({ method, path, upload }) => `${method} ${path} ${upload}`)).toEqual([
      `POST /v1/uploaders/${PRESET_ID}/assets part`,
      `POST /v1/uploaders/${PRESET_ID}/assets/${started.id}/parts part`,
      `GET /v1/uploaders/${PRESET_ID}/assets/${started.id} null`,
    ]);
    expect(new Set(sent.map(({ authorization }) => authorization))).toEqual(
      new Set(["Bearer clct_token-1"]),
    );
    expect(issued).toBe(1);
  });

  it("has only upload methods and no way to sign tokens", () => {
    const { client } = createPresetClient();
    expect(Object.keys(client.assets).sort()).toEqual([
      "classify",
      "create",
      "retrieve",
      "uploadPart",
      "waitForDecision",
    ]);
    expect("clientTokens" in client).toBe(false);
  });

  it("keeps tokens out of logs and JSON", async () => {
    const { client } = createPresetClient("clct_secret-token");
    const { inspect } = await import("node:util");
    expect(inspect(client)).not.toContain("clct_secret-token");
    expect(JSON.stringify(client)).not.toContain("clct_secret-token");
    expect(client.toJSON()).toEqual({
      uploaderId: PRESET_ID,
      baseUrl: "https://api.calmlens.com/v1",
    });
  });

  it("refuses an API key", () => {
    expect(
      () =>
        new CalmLensAppClient({
          apiKey: API_KEY,
          uploaderId: PRESET_ID,
        } as never),
    ).toThrow(expect.objectContaining({ code: "sdk/invalid-config" }));
  });

  it("requires an uploader", () => {
    expect(() => new CalmLensAppClient({} as never)).toThrow(
      expect.objectContaining({ code: "sdk/invalid-config" }),
    );
  });

  it("caches uploaderId to projectId so a fresh client without projectId reuses the human pass", async () => {
    const uploaderId = "upl_cache_test_1";
    const projectId = "proj_cache_test_1";
    const baseUrl = "https://api.cache-test.calmlens.test/v1";
    const humanCheck = mock(async () => "turnstile-token-1");
    const sentPasses: (string | null)[] = [];
    let humanCheckCalls = 0;

    const fetchImpl: typeof fetch = async (input, init) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      if (url.pathname === `/v1/projects/${projectId}/human-check`) {
        humanCheckCalls++;
        return Response.json({ pass: "clhp_cached_1", expiresAt: Date.now() + 600_000 });
      }
      const pass = request.headers.get("x-calmlens-human-pass");
      sentPasses.push(pass);
      if (!pass) {
        return Response.json(
          {
            code: "human-check/required",
            message: "Human check required",
            details: { mode: "invisible", action: "upload", projectId },
          },
          { status: 403 },
        );
      }
      return Response.json({
        id: `asset_${sentPasses.length}`,
        name: "photo.png",
        uploaderId,
        createdAt: 1,
        upload: { status: "completed", partsReceived: null },
        classification: { status: "processing", failureReason: null },
      });
    };

    const first = new CalmLensAppClient({
      uploaderId,
      baseUrl,
      fetch: fetchImpl,
      uploadFetch: fetchImpl,
      humanCheck,
    });
    await first.assets.create({ name: "a.png", content: image });

    // A second client without projectId resolves the cached projectId and sends the pass upfront.
    const second = new CalmLensAppClient({
      uploaderId,
      baseUrl,
      fetch: fetchImpl,
      uploadFetch: fetchImpl,
      humanCheck,
    });
    await second.assets.create({ name: "b.png", content: image });

    expect(humanCheck).toHaveBeenCalledTimes(1);
    expect(humanCheckCalls).toBe(1);
    expect(sentPasses).toEqual([null, "clhp_cached_1", "clhp_cached_1"]);
  });
});
