import { describe, expect, test } from "bun:test";
import { CalmLensServerClient } from "../src/server";
import { MockCalmLensAppClient, MockCalmLensServerClient } from "../src/testing";
import { readUploadForm } from "./upload-form";

const MiB = 1024 * 1024;
const PART = 5 * MiB;

/** Distinct bytes, so a part sent at the wrong offset shows. */
const fileOf = (length: number) => Uint8Array.from({ length }, (_, index) => (index * 7) % 251);
const sha256 = (bytes: Uint8Array) => new Bun.CryptoHasher("sha256").update(bytes).digest("hex");

/**
 * An upload answered as the API does for `parallelParts`: parts arrive in any order, and the one
 * that makes the file whole completes it. `together` holds each later part until that many wait.
 */
const partsApi = (total: number, { together = 1 }: { together?: number } = {}) => {
  const count = Math.ceil(total / PART);
  const parts = new Map<number, { bytes: Uint8Array; sha256: string | null; key: string | null }>();
  const sent: number[] = [];
  const waiting: (() => void)[] = [];
  const api = {
    parts,
    sent,
    listed: 0,
    /** The part answered with an error instead of being stored. */
    refuse: 0,
    starts: [] as URLSearchParams[],
    client: undefined as unknown as CalmLensServerClient,
    file: () => Buffer.concat(Array.from({ length: count }, (_, i) => parts.get(i + 1)!.bytes)),
  };
  const asset = () => ({
    id: "asset-1",
    classification: { status: "queued", moderation: { decision: null } },
    upload:
      parts.size === count
        ? { status: "completed", updatedAt: 1, partsReceived: null, expiresAt: null }
        : { status: "uploading", updatedAt: 1, partsReceived: parts.size, expiresAt: 5 },
  });
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    if (init?.method === "GET" && url.pathname.endsWith("/parts")) {
      api.listed++;
      return Response.json({
        assetId: "asset-1",
        parts: [...parts].map(([partNumber, part]) => ({
          partNumber,
          sizeInBytes: part.bytes.byteLength,
          sha256: part.sha256,
        })),
      });
    }
    if (init?.method === "GET" || headers.get("idempotency-replay-only") === "true")
      return Response.json(asset());
    const partNumber = Number(url.searchParams.get("partNumber"));
    let bytes = new Uint8Array(await new Response(init?.body).arrayBuffer());
    if (partNumber === 1) {
      api.starts.push(url.searchParams);
      bytes = readUploadForm(bytes, headers.get("content-type")).file.bytes as typeof bytes;
    } else {
      await new Promise<void>((resolve) => {
        waiting.push(resolve);
        if (waiting.length >= together) for (const go of waiting) go();
      });
    }
    expect(url.searchParams.get("sha256")).toBe(sha256(bytes));
    if (partNumber === api.refuse) {
      return Response.json(
        {
          code: "upload/checksum-mismatch",
          message: "",
          requestId: "r",
          details: { scope: "part" },
        },
        { status: 400 },
      );
    }
    sent.push(partNumber);
    parts.set(partNumber, {
      bytes,
      sha256: url.searchParams.get("sha256"),
      key: headers.get("idempotency-key"),
    });
    return Response.json(asset());
  }) as typeof globalThis.fetch;
  api.client = new CalmLensServerClient({
    apiKey: "key",
    projectId: "project-1",
    partSizeBytes: PART,
    fetch,
  });
  return api;
};

describe("parts sent together", () => {
  test("later parts go several at once with their checksums and keys", async () => {
    const file = fileOf(27 * MiB);
    // Parts 2 to 5 are answered only once all four are waiting.
    const api = partsApi(file.byteLength, { together: 4 });
    const result = await api.client.assets.create({
      name: "clip.mp4",
      content: { uint8Array: file, type: "video/mp4", sha256: sha256(file) },
      idempotencyKey: "together",
    });
    expect(result.upload.status).toBe("completed");
    expect(api.starts.map((query) => query.get("parallelParts"))).toEqual(["true"]);
    expect(api.starts[0]!.get("totalSha256")).toBe(sha256(file));
    expect(api.parts.get(1)!.key).toBe("together");
    expect(api.parts.get(6)!.key).toBe("together:part-6");
    expect(api.file().equals(Buffer.from(file))).toBe(true);
  });

  test("a resumed upload lists its parts and sends only the missing ones", async () => {
    const file = fileOf(27 * MiB);
    const api = partsApi(file.byteLength);
    api.refuse = 3;
    const upload = () =>
      api.client.assets.create({
        name: "clip.mp4",
        content: { data: new Blob([file]), type: "video/mp4" },
        idempotencyKey: "resume",
      });
    await expect(upload()).rejects.toMatchObject({
      code: "upload/checksum-mismatch",
      idempotencyKey: "resume",
    });
    expect(api.listed).toBe(0);
    const had = [...api.parts.keys()];
    api.refuse = 0;
    api.sent.length = 0;
    expect((await upload()).upload.status).toBe("completed");
    expect(api.sent.toSorted()).toEqual([1, 2, 3, 4, 5, 6].filter((n) => !had.includes(n)));
    expect(api.file().equals(Buffer.from(file))).toBe(true);
  });

  test("checksums and parallelParts need bytes, and parallelParts a part", async () => {
    const { client, starts } = partsApi(PART);
    await expect(
      client.assets.create({
        name: "note.txt",
        part: { plainText: "note", type: "text/plain" },
        parallelParts: true,
      }),
    ).rejects.toMatchObject({ code: "sdk/invalid-argument" });
    await expect(
      client.assets.create({
        name: "a.png",
        content: { uint8Array: fileOf(4), type: "image/png" },
        // @ts-expect-error parallelParts starts an upload with a part.
        parallelParts: true,
      }),
    ).rejects.toMatchObject({ code: "sdk/invalid-argument" });
    expect(starts).toEqual([]);
  });
});

describe("the mock's parallel uploads", () => {
  const file = fileOf(2 * PART + 10);
  const pieces = [file.subarray(0, PART), file.subarray(PART, 2 * PART), file.subarray(2 * PART)];
  const start = (client: MockCalmLensServerClient, totalSha256?: string) =>
    client.assets.create({
      name: "clip.mp4",
      part: { uint8Array: pieces[0]!, type: "video/mp4", sha256: sha256(pieces[0]!) },
      totalSizeInBytes: file.byteLength,
      totalSha256,
      parallelParts: true,
    });

  test("parts arrive in any order, and the last to arrive completes the upload", async () => {
    const client = new MockCalmLensServerClient({ apiKey: "key", partSizeBytes: PART });
    const { id: assetId, upload, createdAt } = await start(client, sha256(file));
    expect((upload as { expiresAt?: number | null }).expiresAt).toBeGreaterThan(createdAt);
    const send = (partNumber: number, uint8Array: Uint8Array, checksum = sha256(uint8Array)) =>
      client.assets.uploadPart({ assetId, part: { uint8Array, partNumber, sha256: checksum } });
    await expect(send(3, pieces[2]!, sha256(file))).rejects.toMatchObject({
      code: "upload/checksum-mismatch",
      details: { scope: "part" },
    });
    expect((await send(3, pieces[2]!)).upload).toMatchObject({
      status: "uploading",
      partsReceived: 2,
    });
    await expect(send(3, fileOf(11).subarray(1))).rejects.toMatchObject({
      code: "upload-part/conflict",
    });
    expect((await send(3, pieces[2]!)).upload.partsReceived).toBe(2);
    const done = await send(2, pieces[1]!);
    expect(done.upload).toMatchObject({
      status: "completed",
      partsReceived: null,
      expiresAt: null,
    });
    expect(done.content.sizeInBytes).toBe(file.byteLength);
  });

  test("a file that isn't the one declared is removed", async () => {
    const client = new MockCalmLensServerClient({ apiKey: "key", partSizeBytes: PART });
    const { id: assetId } = await start(client, sha256(pieces[0]!));
    await client.assets.uploadPart({
      assetId,
      part: { uint8Array: pieces[1]!, partNumber: 2 },
    });
    await expect(
      client.assets.uploadPart({ assetId, part: { uint8Array: pieces[2]!, partNumber: 3 } }),
    ).rejects.toMatchObject({ code: "upload/checksum-mismatch", details: { scope: "file" } });
    await expect(client.assets.retrieve({ assetId })).rejects.toMatchObject({
      code: "asset/not-found",
    });
  });
});

describe("what an upload token fixes", () => {
  const client = new CalmLensServerClient({ apiKey: "key", projectId: "project-1" });

  test("its asset's fields and limits are signed into the token", async () => {
    const { token } = await client.clientTokens.sign({
      upload: {
        uploaderId: "uploader-1",
        singleUse: false,
        name: "photo.jpg",
        visibility: "private",
        processingOptions: { retainContent: true },
        maxSizeInBytes: 1024,
        allowedContentTypes: ["image/jpeg", "image/png"],
        metadata: { order: 7 },
        tags: ["source"],
        policyId: "pol_1",
      },
    });
    const body = token.slice("clct_".length).split(".")[0]!;
    expect(JSON.parse(Buffer.from(body, "base64url").toString()).u).toEqual({
      u: "uploader-1",
      l: "photo.jpg",
      v: "private",
      o: { retainContent: true },
      s: 1024,
      c: "image/jpeg,image/png",
      m: { order: 7 },
      g: ["source"],
      y: "pol_1",
    });
  });

  test("the mock moderates an upload with its token's policy, one of the organisation's", async () => {
    const server = new MockCalmLensServerClient({ apiKey: "key", projectId: "project-1" });
    await server.projects.updateSettings({ settings: { nativeApps: true } });
    const policy = await server.policies.create({ presetId: "children-platform" });
    const { uploaders } = await server.uploaders.ensure({
      uploaders: [{ key: "photos", name: "Photos", access: "token" }],
    });
    const uploaderId = uploaders[0]!.id;
    const upload = async (policyId: string) => {
      const { token } = await server.clientTokens.sign({ upload: { uploaderId, policyId } });
      const app = new MockCalmLensAppClient({ uploaderId, token, mockOptions: { server } });
      return app.assets.create({
        name: "photo.png",
        content: { data: new Uint8Array([1]), type: "image/png" },
      });
    };
    const { id } = await upload(policy.id);
    expect((await server.assets.retrieve({ assetId: id })).policyId).toBe(policy.id);
    await expect(upload("pol_00000000000000000000")).rejects.toMatchObject({
      code: "policy/not-found",
    });
  });

  test.each([
    { name: " " },
    { visibility: "hidden" as "private" },
    { maxSizeInBytes: 0 },
    { allowedContentTypes: [] },
    { allowedContentTypes: ["not a type"] },
    { metadata: { a: "x".repeat(8192) } },
    { tags: [""] },
    { policyId: " " },
    { policyId: "p".repeat(65) },
  ])("a value the API would refuse isn't signed: %j", async (fields) => {
    await expect(
      client.clientTokens.sign({ upload: { uploaderId: "uploader-1", ...fields } }),
    ).rejects.toMatchObject({ code: "sdk/invalid-argument" });
  });
});
