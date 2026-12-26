import { describe, expect, it, mock } from "bun:test";
import { Buffer } from "node:buffer";
import { readFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { PUBLIC_ERROR_CODES } from "../src/contract/PublicErrorCodes.js";
import { MIN_MULTIPART_UPLOAD_PART_BYTES } from "../src/contract/SharedConstants.js";
import { CalmLensError, CalmLensServerClient } from "../src/server";
import {
  createMockApiKey,
  getImageTestCategories,
  InMemoryMockDatabaseStorage,
  InMemoryMockImageStorage,
  MockCalmLensAppClient,
  MockCalmLensServerClient,
  type MockDatabaseStorage,
  type MockImageStorage,
  mockDecision,
  testInputForSignal,
} from "../src/testing";

const projectId = "proj_8fK2mQx7Lp4NvB3tRz9Y";
// A key that downloads and works with the trash, as the trash tests need.
const apiKey = createMockApiKey([
  { actions: ["assets:download", "assets:trash"], folderId: null, includeSubfolders: true },
]);
const pngBase64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const largePartBytes = new Uint8Array(MIN_MULTIPART_UPLOAD_PART_BYTES);
largePartBytes.fill(1);
const fixtureRoot = resolve(import.meta.dir, "../test-files");
const imageFixtures = [
  { fileName: "test_small.png", type: "image/png" },
  { fileName: "test_cat_1.jpg", type: "image/jpeg" },
  { fileName: "test_gif.gif", type: "image/gif" },
] as const;
const multipartImageFixtures = [
  { fileName: "large.jpg", type: "image/jpeg" },
  { fileName: "racy.png", type: "image/png" },
] as const;

const createClient = (
  mockOptions: ConstructorParameters<typeof MockCalmLensServerClient>[0]["mockOptions"] = {},
  apiKeyValue = apiKey,
  clientOptions: { cdnBaseUrl?: string } = {},
) =>
  new MockCalmLensServerClient({
    apiKey: apiKeyValue,
    projectId,
    ...clientOptions,
    mockOptions: {
      createId: (prefix) => `${prefix}_987fcdeb51a243d7b890`,
      now: () => 1_700_000_000_000,
      ...mockOptions,
    },
  });

const fixtureAssetId = (tag: string, fileName: string) =>
  `asset_${`${tag}${basename(fileName).replaceAll(/[^a-zA-Z0-9]/g, "")}`.slice(0, 20).padEnd(20, "0")}`;

const readFixtureBytes = async (fileName: string) =>
  new Uint8Array(await readFile(resolve(fixtureRoot, fileName)));

const expectServedBytesToEqual = async (
  client: MockCalmLensServerClient,
  assetId: string,
  expectedBytes: Uint8Array,
) => {
  const response = await client.cdn.serve({ assetId: assetId });
  expect(response.status).toBe(200);
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(expectedBytes);
};

/**
 * The fixture's bytes, repeated past the 5 MiB a non-final part needs, split into a 5 MiB first
 * part and the rest.
 */
const splitForMockMultipart = (fixture: Uint8Array) => {
  const copies = Math.ceil((MIN_MULTIPART_UPLOAD_PART_BYTES + 1) / fixture.byteLength);
  const bytes = new Uint8Array(fixture.byteLength * copies);
  for (let copy = 0; copy < copies; copy++) bytes.set(fixture, copy * fixture.byteLength);
  return {
    bytes,
    firstPart: bytes.subarray(0, MIN_MULTIPART_UPLOAD_PART_BYTES),
    finalPart: bytes.subarray(MIN_MULTIPART_UPLOAD_PART_BYTES),
  };
};

describe("MockCalmLensServerClient", () => {
  it("creates, stores, retrieves, and lists base64 image assets", async () => {
    const imageStorage = new InMemoryMockImageStorage();
    const client = createClient({ imageStorage });

    const asset = await client.assets.create({
      name: "test-image.png",
      content: {
        base64: `data:image/png;base64,${pngBase64}`,
        type: "image/png",
      },
      visibility: "public",
    });

    expect(asset.id).toBe("asset_987fcdeb51a243d7b890");
    expect(asset.type).toBe("image");
    expect(asset.classification.status).toBe("processing");
    expect(asset.classification.moderation.decision).toBe(null);
    expect(asset.content).toMatchObject({ status: "stored", format: "image/png" });
    expect(asset.visibility).toBe("public");
    await expect(client.assets.retrieve({ assetId: asset.id })).resolves.toEqual(asset);
    await expect(imageStorage.getContent(asset.id)).resolves.toMatchObject({ type: "image/png" });

    const page = await client.assets.list({ pageSize: 10 });
    expect(page.items).toEqual([asset]);
    expect(page.nextCursor).toBeNull();
    expect(page.hasMore).toBe(false);
  });

  it("creates normal image assets from byte-compatible inputs", async () => {
    const pngBytes = Buffer.from(pngBase64, "base64");

    for (const content of [
      { uint8Array: Uint8Array.from(pngBytes) },
      { buffer: Buffer.from(pngBytes) },
      { buffer: Uint8Array.from(pngBytes).buffer },
    ]) {
      const imageStorage = new InMemoryMockImageStorage();
      const client = createClient({ imageStorage });
      const asset = await client.assets.create({
        name: "typed-array-image.png",
        content: {
          ...content,
          type: "image/png",
        },
      });

      expect(asset.type).toBe("image");
      expect(asset.content.sizeInBytes).toBe(pngBytes.length);
      const stored = await imageStorage.getContent(asset.id);
      expect(stored?.parts.get(1)?.byteLength).toBe(pngBytes.length);
    }
  });

  it("serves fixture images uploaded through base64 without byte corruption", async () => {
    for (const fixture of imageFixtures) {
      const bytes = await readFixtureBytes(fixture.fileName);
      const client = createClient({
        createId: () => fixtureAssetId("base64", fixture.fileName),
      });

      const asset = await client.assets.classify({
        name: fixture.fileName,
        content: {
          base64: Buffer.from(bytes).toString("base64"),
          type: fixture.type,
        },
      });

      await expectServedBytesToEqual(client, asset.id, bytes);
    }
  });

  it("serves fixture images uploaded through uint8Array without byte corruption", async () => {
    for (const fixture of imageFixtures) {
      const bytes = await readFixtureBytes(fixture.fileName);
      const client = createClient({
        createId: () => fixtureAssetId("uint8", fixture.fileName),
      });

      const asset = await client.assets.classify({
        name: fixture.fileName,
        content: {
          uint8Array: bytes,
          type: fixture.type,
        },
      });

      await expectServedBytesToEqual(client, asset.id, bytes);
    }
  });

  it("serves fixture images uploaded through multipart base64 without byte corruption", async () => {
    for (const fixture of multipartImageFixtures) {
      const { bytes, firstPart, finalPart } = splitForMockMultipart(
        await readFixtureBytes(fixture.fileName),
      );
      const client = createClient({
        createId: () => fixtureAssetId("mpB64", fixture.fileName),
      });

      const uploading = await client.assets.create({
        name: fixture.fileName,
        part: {
          base64: Buffer.from(firstPart).toString("base64"),
          type: fixture.type,
        },
      });

      const completed = await client.assets.uploadPart({
        assetId: uploading.id,
        part: {
          base64: Buffer.from(finalPart).toString("base64"),
          partNumber: 2,
          isFinal: true,
        },
      });

      // The CDN withholds an asset until it is moderated.
      await client.completeProcessing(completed.id);
      await expectServedBytesToEqual(client, completed.id, bytes);
    }
  });

  it("serves fixture images uploaded through multipart uint8Array without byte corruption", async () => {
    for (const fixture of multipartImageFixtures) {
      const { bytes, firstPart, finalPart } = splitForMockMultipart(
        await readFixtureBytes(fixture.fileName),
      );
      const client = createClient({
        createId: () => fixtureAssetId("mpU8", fixture.fileName),
      });

      const uploading = await client.assets.create({
        name: fixture.fileName,
        part: {
          uint8Array: firstPart,
          type: fixture.type,
        },
      });

      const completed = await client.assets.uploadPart({
        assetId: uploading.id,
        part: {
          uint8Array: finalPart,
          partNumber: 2,
          isFinal: true,
        },
      });

      // The CDN withholds an asset until it is moderated.
      await client.completeProcessing(completed.id);
      await expectServedBytesToEqual(client, completed.id, bytes);
    }
  });

  it("creates website assets from URLs", async () => {
    const client = createClient();

    const asset = await client.assets.create({
      name: "site",
      url: "https://example.com",
    });

    expect(asset.type).toBe("website");
    expect(asset.externalUrl).toBe("https://example.com");
  });

  it("stores the tags an upload is created with, from a raw upload or a URL", async () => {
    const client = createClient();

    const uploaded = await client.assets.create({
      name: "photo.png",
      content: { base64: pngBase64, type: "image/png" },
      tags: ["catalogue", "backpacks"],
    });
    const site = await client.assets.create({
      name: "site",
      url: "https://example.com",
      tags: ["landing"],
    });

    expect(uploaded.tags).toEqual(["catalogue", "backpacks"]);
    expect((await client.assets.retrieve({ assetId: site.id })).tags).toEqual(["landing"]);
  });

  it("supports multipart create and uploadPart flows", async () => {
    const imageStorage = new InMemoryMockImageStorage();
    const client = createClient({ imageStorage });

    const uploading = await client.assets.create({
      name: "large.png",
      part: {
        uint8Array: largePartBytes,
        type: "application/pdf",
      },
    });

    expect(uploading.upload).toMatchObject({ status: "uploading", partsReceived: 1 });
    expect(uploading.classification.status).toBe("queued");

    const updated = await client.assets.uploadPart({
      assetId: uploading.id,
      part: {
        uint8Array: [1, 2, 3],
        partNumber: 2,
        isFinal: true,
      },
    });

    // Like the API, a completed upload no longer counts its parts.
    expect(updated.upload).toMatchObject({ status: "completed", partsReceived: null });
    expect(updated.classification.status).toBe("processing");
    const stored = await imageStorage.getContent(uploading.id);
    expect(stored?.parts.size).toBe(2);
  });

  it("rejects invalid multipart create fields", async () => {
    const client = createClient();
    await expect(
      client.assets.create({
        name: "wrong-part.png",
        part: {
          base64: pngBase64,
          type: "image/png",
          partNumber: 2,
        },
      }),
    ).rejects.toMatchObject({ code: PUBLIC_ERROR_CODES.UPLOAD_USE_UPLOAD_PART.getId() });

    for (const options of [
      {
        name: "not-multipart.png",
        content: { base64: pngBase64, type: "image/png" },
        isFinal: true,
      },
      {
        name: "too-small-part.bin",
        part: { uint8Array: [1, 2, 3], type: "application/pdf" },
      },
      {
        name: "invalid-base64-boundary.bin",
        part: { base64: "AQI", type: "application/pdf" },
      },
    ]) {
      const error = await client.assets.create(options as never).catch((caught) => caught);
      expect(error).toBeInstanceOf(CalmLensError);
      expect(error.code).toBe(PUBLIC_ERROR_CODES.UPLOAD_PAYLOAD_INVALID.getId());
    }
  });

  it("rejects unsupported upload MIME types", async () => {
    const client = createClient();
    for (const [options, mimeType] of [
      [
        {
          name: "invalid-octet-stream.bin",
          content: { base64: pngBase64, type: "application/octet-stream" },
        },
        "application/octet-stream",
      ],
      [
        {
          name: "invalid-multipart.bin",
          part: { base64: pngBase64, type: "multipart/form-data; boundary=abc", isFinal: true },
        },
        "multipart/form-data; boundary=abc",
      ],
    ] as const) {
      const error = await client.assets.create(options as never).catch((caught) => caught);
      expect(error).toBeInstanceOf(CalmLensError);
      expect(error.code).toBe(PUBLIC_ERROR_CODES.UPLOAD_UNSUPPORTED_TYPE.getId());
      expect(error.details).toEqual({ mimeType, source: "calmlens" });
      // The client sends the upload; the in-memory API refuses it with 415, as the API does.
      expect(client.calls.at(-1)).toMatchObject({ operation: "assets.create", status: 415 });
    }
    expect(await client.assets.list()).toMatchObject({ items: [] });
    client.clearCalls();
    // Untyped JavaScript may leave the type out; only a typed Blob in { data } supplies one.
    for (const options of [
      { name: "untyped.png", content: { base64: pngBase64 } },
      { name: "untyped-part.png", part: { base64: pngBase64, isFinal: true } },
      { name: "untyped-blob.png", content: { data: new Blob([Buffer.from(pngBase64, "base64")]) } },
    ]) {
      const error = await client.assets.create(options as never).catch((caught) => caught);
      expect(error).toBeInstanceOf(CalmLensError);
      expect(error.code).toBe(PUBLIC_ERROR_CODES.UPLOAD_UNSUPPORTED_TYPE.getId());
      expect(error.details.source).toBe("calmlens");
    }
    expect(client.calls).toHaveLength(0);
    const typed = await client.assets.create({
      name: "typed-blob.png",
      content: { data: new Blob([Buffer.from(pngBase64, "base64")], { type: "image/png" }) },
    } as never);
    expect(typed.type).toBe("image");
    expect(client.calls.at(-1)?.query.contentType).toBe("image/png");
  });

  it("lists child assets using the database storage", async () => {
    const databaseStorage = new InMemoryMockDatabaseStorage();
    const client = createClient({ databaseStorage });
    const parent = await client.assets.create({ name: "parent", url: "https://example.com" });
    await databaseStorage.createAsset({
      ...parent,
      id: "asset_aaaaaaaaaaaaaaaaaaaa",
      name: "child",
      parentId: parent.id,
    });

    const children = await client.assets.listChildren({
      assetId: parent.id,
      pageSize: 10,
    });

    expect(children.items).toHaveLength(1);
    expect(children.items[0]?.name).toBe("child");
  });

  it("moves child assets with their parent, and refuses moving a child on its own", async () => {
    const databaseStorage = new InMemoryMockDatabaseStorage();
    const client = createClient({ databaseStorage });
    const folder = await client.folders.create({ name: "Pages" });
    const parent = await client.assets.create({ name: "parent", url: "https://example.com" });
    const child = await databaseStorage.createAsset({
      ...parent,
      id: "asset_aaaaaaaaaaaaaaaaaaaa",
      name: "page 1",
      parentId: parent.id,
    });

    const moved = await client.assets.move({ assetId: parent.id, folderId: folder.id });
    expect(moved.folderId).toBe(folder.id);
    const [stored] = (await client.assets.listChildren({ assetId: parent.id })).items;
    expect(stored?.folderId).toBe(folder.id);

    const alone = await client.assets.move({ assetId: child.id, folderId: null }).catch((e) => e);
    expect(alone.code).toBe(PUBLIC_ERROR_CODES.ASSET_CHILD_NOT_MOVABLE.getId());
    const batch = await client.assets
      .batch({ operation: "move", folderId: null, assetIds: [child.id] })
      .catch((e) => e);
    expect(batch.code).toBe(PUBLIC_ERROR_CODES.ASSET_CHILD_NOT_MOVABLE.getId());

    await client.assets.batch({ operation: "move", folderId: null, assetIds: [parent.id] });
    const [back] = (await client.assets.listChildren({ assetId: parent.id })).items;
    expect(back?.folderId).toBeNull();
  });

  it("signs asset URLs its CDN serves without the API key until they expire", async () => {
    let now = 1_700_000_000_000;
    const sharingKey = createMockApiKey([
      { actions: ["assets:share"], folderId: null, includeSubfolders: true },
    ]);
    const client = createClient({ now: () => now }, sharingKey, {
      cdnBaseUrl: "https://mock-cdn.test/v1",
    });
    const asset = await client.assets.classify({
      name: "private.png",
      visibility: "private",
      content: { base64: pngBase64, type: "image/png" },
    });

    // Without a resource, the URL is signed for the rendered file and serves it as it is.
    const signed = await client.cdn.signAssetUrl({ assetId: asset.id, expiresIn: 60 });
    expect(signed.url).toStartWith(`https://mock-cdn.test/v1/assets/${projectId}/sig_`);
    expect(signed.url).toEndWith("/rendered");
    expect(signed.expiresAt).toBe(now + 60_000);
    const rendered = await client.fetchCdn(signed.url);
    expect(rendered.status).toBe(200);
    expect(rendered.headers.get("content-type")).toBe("image/png");
    expect((await client.fetchCdn(`${signed.url}/@thumbnail`)).status).toBe(200);
    expect((await client.fetchCdn(signed.url.replace(/\/rendered$/, "/original"))).status).toBe(
      403,
    );
    // Only a URL signed for the original serves it, and each URL ends in its resource.
    const original = await client.cdn.signAssetUrl({ assetId: asset.id, resource: "original" });
    expect(original.url).toEndWith("/original");
    expect((await client.fetchCdn(original.url)).status).toBe(200);
    const thumbnail = await client.cdn.signAssetUrl({
      assetId: asset.id,
      resource: "rendered",
      lens: "thumbnail",
    });
    expect(thumbnail.url).toEndWith("/rendered/@thumbnail");
    expect((await client.fetchCdn(thumbnail.url)).status).toBe(200);
    expect(
      (await client.fetchCdn(thumbnail.url.replace("/rendered/@thumbnail", "/original"))).status,
    ).toBe(403);
    await expect(
      client.cdn.signAssetUrl({ assetId: asset.id, original: true } as never),
    ).rejects.toMatchObject({ code: "sdk/invalid-argument" });
    const unsigned = await client.fetchCdn(
      client.cdn.getAssetUrl({ assetId: asset.id, resource: "rendered" }),
    );
    expect(await unsigned.json()).toMatchObject({ code: "asset/not-found" });

    // The client signs any lifetime; the CDN refuses one over 24 hours, naming the maximum.
    const tooLong = await client.cdn.signAssetUrl({ assetId: asset.id, expiresIn: 86_400 * 2 });
    const refused = await client.fetchCdn(tooLong.url);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({
      code: "signed-url/invalid",
      details: { maxExpiresInSeconds: 86_400 },
    });
    // A region that isn't a viewer country is refused by the CDN's claims schema.
    const unknownRegion = await client.fetchCdn(
      `${signed.url}?viewerClaims=${encodeURIComponent(JSON.stringify({ region: "XX" }))}`,
    );
    expect(unknownRegion.status).toBe(400);
    expect(await unknownRegion.json()).toMatchObject({ code: "viewer-claims/invalid" });

    now += 60_000;
    const expired = await client.fetchCdn(signed.url);
    expect(expired.status).toBe(403);
    expect(await expired.json()).toMatchObject({ code: "signed-url/expired" });
    await expect(client.cdn.getAssetInfo(signed.url)).rejects.toMatchObject({
      code: "signed-url/expired",
      status: 403,
    });
  });

  it("builds CDN URLs and serves assets from the standard client", async () => {
    const fetchMock = mock(async () => new Response("asset-bytes", { status: 200 }));
    const client = new CalmLensServerClient({
      apiKey,
      projectId,
      cdnBaseUrl: "https://cdn.test/v1/",
      cdnFetch: fetchMock as typeof fetch,
    });

    expect(
      client.cdn.getAssetUrl({
        assetId: "asset-id",
        resource: "rendered",
        lens: "thumbnail",
      }),
    ).toBe(`https://cdn.test/v1/assets/${projectId}/asset-id/rendered/@thumbnail`);

    expect(
      client.cdn.getAssetUrl({
        assetId: "asset-id",
        resource: "rendered",
        lens: "thumbnail",
        viewerClaims: { ageConfirmed: true },
      }),
    ).toBe(
      `https://cdn.test/v1/assets/${projectId}/asset-id/rendered/@thumbnail?viewerClaims=%7B%22ageConfirmed%22%3Atrue%7D`,
    );
    expect(
      client.cdn.getAssetUrl({
        assetId: "asset-id",
        resource: "rendered",
        viewerClaims: { ageConfirmed: false },
      }),
    ).toBe(`https://cdn.test/v1/assets/${projectId}/asset-id/rendered`);

    expect(
      client.cdn.getAssetUrl({
        assetId: "asset-id",
        resource: "rendered",
        transform: "width=1024,format=png,blur=2",
      }),
    ).toBe(
      `https://cdn.test/v1/assets/${projectId}/asset-id/rendered/width=1024,format=png,blur=2`,
    );

    expect(
      client.cdn.getAssetUrl({
        assetId: "asset-id",
        resource: "rendered",
        transform: { width: 1024, format: "png" },
      }),
    ).toBe(`https://cdn.test/v1/assets/${projectId}/asset-id/rendered/format=png,width=1024`);

    expect(
      client.cdn.getAssetUrl({
        assetId: "asset-id",
        resource: "rendered",
        transform: { border: { color: "#fff", width: 2 }, format: "webp" },
      }),
    ).toBe(
      `https://cdn.test/v1/assets/${projectId}/asset-id/rendered/border.color=fff,border.width=2,format=webp`,
    );

    expect(() =>
      client.cdn.getAssetUrl({
        assetId: "asset-id",
        resource: "rendered",
        transform: { "../width": 10 },
      }),
    ).toThrow(expect.objectContaining({ code: "sdk/invalid-argument" }));

    const response = await client.cdn.serve({
      assetId: "asset-id",
      resource: "original",
      init: { headers: { Accept: "image/png" } },
    });

    expect(await response.text()).toBe("asset-bytes");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`https://cdn.test/v1/assets/${projectId}/asset-id/original`);
    expect(new Headers(init.headers).get("accept")).toBe("image/png");
    expect(new Headers(init.headers).get("x-api-key")).toBe(apiKey);
    expect(init.redirect).toBe("manual");
  });

  it("ensures custom lenses, changing them in place", async () => {
    const client = createClient();
    const initialDefinition = {
      identifier: "picmagic-normal",
      name: "PicMagic normal",
      type: "image" as const,
      active: true,
      transform: { fit: "scale-down", width: 1024, format: "png" },
    };
    const uhdDefinition = {
      ...initialDefinition,
      identifier: "picmagic-uhd",
      name: "PicMagic UHD",
      transform: { fit: "scale-down", width: 2048, format: "png" },
    };

    const [created, uhd] = await client.lenses.ensure({
      lenses: [initialDefinition, uhdDefinition],
    });
    const [repeated] = await client.lenses.ensure({
      lenses: [
        {
          ...initialDefinition,
          description: null,
          transform: { format: "png", width: 1024, fit: "scale-down" },
        },
      ],
    });
    expect(repeated).toEqual(created);
    expect(uhd.identifier).toBe("picmagic-uhd");

    const [updated] = await client.lenses.ensure({
      lenses: [{ ...initialDefinition, name: "PicMagic updated" }],
    });
    expect(updated).toMatchObject({ id: created.id, name: "PicMagic updated" });
    const { items } = await client.lenses.list();
    expect(items.map(({ identifier, name }) => [identifier, name]).sort()).toEqual([
      ["picmagic-normal", "PicMagic updated"],
      ["picmagic-uhd", "PicMagic UHD"],
    ]);
  });

  it("serves in-memory asset content from the mock CDN", async () => {
    const client = createClient({}, apiKey, { cdnBaseUrl: "https://mock-cdn.test/v1" });
    const asset = await client.assets.classify({
      name: "test-image.png",
      content: {
        base64: pngBase64,
        type: "image/png",
      },
    });

    const response = await client.cdn.serve({
      assetId: asset.id,
      lens: "thumbnail",
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("image/png");
    expect(response.headers.get("X-Mock-CalmLens-CDN-URL")).toBe(
      `https://mock-cdn.test/v1/assets/${projectId}/${asset.id}/rendered/@thumbnail`,
    );
    expect(new Uint8Array(await response.arrayBuffer()).length).toBeGreaterThan(0);
  });

  it("serves in-memory asset content from the mock CDN by externalId", async () => {
    const client = createClient({}, apiKey, { cdnBaseUrl: "https://mock-cdn.test/v1" });
    const externalId = "UP-test-upload-id";
    const asset = await client.assets.classify({
      name: "test-image.png",
      externalId,
      content: {
        base64: pngBase64,
        type: "image/png",
      },
    });

    expect(asset.externalId).toBe(externalId);

    const response = await client.cdn.serve({ externalId, lens: "thumbnail" });

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("image/png");
    expect(response.headers.get("X-Mock-CalmLens-CDN-URL")).toBe(
      `https://mock-cdn.test/v1/assets/${projectId}/ext:${externalId}/rendered/@thumbnail`,
    );
    expect(new Uint8Array(await response.arrayBuffer()).length).toBeGreaterThan(0);
  });

  it("accepts storage overrides through mockOptions", async () => {
    class TrackingDatabaseStorage
      extends InMemoryMockDatabaseStorage
      implements MockDatabaseStorage
    {
      createCount = 0;

      override async createAsset(asset: Parameters<MockDatabaseStorage["createAsset"]>[0]) {
        this.createCount += 1;
        return super.createAsset(asset);
      }
    }

    class TrackingImageStorage extends InMemoryMockImageStorage implements MockImageStorage {
      putContentCount = 0;

      override async putContent(
        assetId: string,
        content: Parameters<MockImageStorage["putContent"]>[1],
      ) {
        this.putContentCount += 1;
        return super.putContent(assetId, content);
      }
    }

    const databaseStorage = new TrackingDatabaseStorage();
    const imageStorage = new TrackingImageStorage();
    const client = createClient({ databaseStorage, imageStorage });

    await client.assets.create({
      name: "test-image.png",
      content: {
        base64: pngBase64,
        type: "image/png",
      },
    });

    expect(databaseStorage.createCount).toBe(1);
    expect(imageStorage.putContentCount).toBe(1);
  });

  it("gives each asset it returns the sequence of its latest event, though storage drops it", async () => {
    // A storage that saves only the fields it knows, so it never holds `sequence`.
    class ForgetfulStorage extends InMemoryMockDatabaseStorage {
      override async createAsset(asset: Parameters<MockDatabaseStorage["createAsset"]>[0]) {
        const { sequence: _, ...rest } = asset;
        return super.createAsset(rest as typeof asset);
      }

      override async updateAsset(asset: Parameters<MockDatabaseStorage["updateAsset"]>[0]) {
        const { sequence: _, ...rest } = asset;
        return super.updateAsset(rest as typeof asset);
      }
    }
    const databaseStorage = new ForgetfulStorage();
    const client = createClient({ databaseStorage, moderate: () => "pending" });
    const { nextCursor: start } = await client.events.list();
    const latest = async () => {
      const { items } = await client.events.list({ cursor: start, pageSize: 100 });
      return items.at(-1)!;
    };

    // asset.uploaded only: processing hasn't settled.
    const uploaded = await client.assets.create({
      name: "photo.png",
      content: { base64: pngBase64, type: "image/png" },
    });
    expect(uploaded.sequence).toBe(1);
    // asset.classified and asset.allowed follow.
    const processed = await client.completeProcessing(uploaded.id, "allowed");
    expect((await latest()).resource).toEqual({
      kind: "asset",
      id: uploaded.id,
      externalId: null,
      sequence: 3,
    });
    expect(processed.sequence).toBe(3);
    const decided = await client.decide(uploaded.id, "blocked");
    const decision = await latest();
    expect(decision).toMatchObject({ type: "asset.blocked", resource: { sequence: 4 } });
    expect(decided.sequence).toBe(4);
    expect((await client.assets.retrieve({ assetId: uploaded.id })).sequence).toBe(4);
    expect((await client.assets.list()).items.map((asset) => asset.sequence)).toEqual([4]);
    expect(await databaseStorage.getAsset(uploaded.id)).not.toHaveProperty("sequence");

    // An enqueued event changes no stored state but still takes the asset's next number.
    const queued = await client.enqueueEvent({
      type: "asset.review-requested",
      assetId: uploaded.id,
    });
    const retrieved = await client.events.retrieveAsset(queued);
    expect(retrieved).toMatchObject({ id: uploaded.id, sequence: 5 });
    expect(queued.resource?.sequence).toBe(5);
    expect(client.callsTo("events.retrieveAsset").at(-1)?.path).toBe(`/assets/${uploaded.id}`);
  });

  it("events.retrieveAsset resolves to null for an event that isn't about an asset, sending nothing", async () => {
    const client = createClient();
    const event = await client.enqueueEvent({ type: "api-key.created" });
    client.clearCalls();
    expect(await client.events.retrieveAsset(event)).toBeNull();
    expect(client.calls).toEqual([]);
  });

  it("rejects invalid create and retrieve input with the real client's error codes", async () => {
    const realClient = new CalmLensServerClient({
      apiKey: "key",
      projectId,
      fetch: (async () =>
        Response.json(
          { code: PUBLIC_ERROR_CODES.ASSET_NOT_FOUND.getId(), message: "not found" },
          { status: 404 },
        )) as typeof fetch,
    });
    const invalidPayload = PUBLIC_ERROR_CODES.UPLOAD_PAYLOAD_INVALID.getId();
    const invalidArgument = "sdk/invalid-argument";
    const cases: Array<
      [string, (client: CalmLensServerClient | MockCalmLensServerClient) => Promise<unknown>]
    > = [
      [invalidPayload, (client) => client.assets.create({ name: "missing-content" } as never)],
      [invalidArgument, (client) => client.assets.retrieve({ assetId: "" })],
      [
        PUBLIC_ERROR_CODES.ASSET_NOT_FOUND.getId(),
        (client) => client.assets.retrieve({ assetId: "asset_987fcdeb51a243d7b000" }),
      ],
    ];
    for (const [code, run] of cases) {
      for (const client of [realClient, createClient()]) {
        const error = (await run(client).catch((caught) => caught)) as CalmLensError;
        expect(error).toBeInstanceOf(CalmLensError);
        expect(error.code).toBe(code);
      }
    }
    // The client sends an upload without a name; the API's schema refuses it.
    const unnamed = (await createClient()
      .assets.create({ url: "https://example.com" } as never)
      .catch((caught) => caught)) as CalmLensError;
    expect(unnamed.code).toBe("validation/invalid-request");
    expect(unnamed.details.issues).toMatchObject([
      { path: "name", code: "validation/invalid-type" },
    ]);
  });

  it("exposes webhook verification as a static method", async () => {
    await expect(
      CalmLensServerClient.verifyWebhookSignature({
        payload: "{}",
        secret: "key",
        timestamp: "1700000000",
        signature: "v1=9d713ed406bb7076d4123f0dc2c39d2df5c654ed4b0cd56b52c8b4c940bd63ae",
        now: 1700000000 * 1000,
      }),
    ).resolves.toBe(true);
  });

  it("manages folder hierarchy, uniqueness, and moves", async () => {
    let idCounter = 1;
    const client = createClient({
      createId: (prefix) => `${prefix}_${String(idCounter++).padStart(20, "0")}`,
    });

    // 1. Create root folders
    const marketing = await client.folders.create({ name: "Marketing" });
    const product = await client.folders.create({ name: "Product" });

    expect(marketing.name).toBe("Marketing");
    expect(marketing.parentId).toBeNull();
    expect(product.name).toBe("Product");

    // 2. Reject duplicate name at same level
    await expect(client.folders.create({ name: "Marketing" })).rejects.toMatchObject({
      code: PUBLIC_ERROR_CODES.FOLDER_DUPLICATE_NAME.getId(),
    });

    // 3. Create nested child folder
    const campaigns = await client.folders.create({
      name: "Campaigns",
      parentId: marketing.id,
    });
    expect(campaigns.parentId).toBe(marketing.id);

    // 4. Same name under different parent is allowed
    const productCampaigns = await client.folders.create({
      name: "Campaigns",
      parentId: product.id,
    });
    expect(productCampaigns.name).toBe("Campaigns");
    expect(productCampaigns.parentId).toBe(product.id);

    // 5. List folders (sorted alphabetically)
    const list = await client.folders.list();
    expect(list.items.map((f) => f.id)).toEqual([marketing.id, product.id]);
    expect((await client.folders.list({ parentId: marketing.id })).items.map((f) => f.id)).toEqual([
      campaigns.id,
    ]);

    const first = await client.folders.list({ pageSize: 1 });
    expect(first.items.map((folder) => folder.id)).toEqual([marketing.id]);
    expect(first.hasMore).toBe(true);
    const second = await client.folders.list({ cursor: first.nextCursor!, pageSize: 1 });
    expect(second.items.map((folder) => folder.id)).toEqual([product.id]);
    expect(second.hasMore).toBe(false);
    const insideCampaigns = await client.folders.list({ parentId: campaigns.id });
    expect(insideCampaigns.items).toEqual([]);
    expect(insideCampaigns.ancestors.map((folder) => folder.id).sort()).toEqual(
      [marketing.id, campaigns.id].sort(),
    );

    // 6. Retrieve folder
    const retrieved = await client.folders.retrieve({ folderId: campaigns.id });
    expect(retrieved).toEqual(campaigns);

    // 7. Update folder name
    const renamed = await client.folders.update({
      folderId: campaigns.id,
      name: "Summer Campaigns",
    });
    expect(renamed.name).toBe("Summer Campaigns");

    // 8. Move folder under another parent
    const moved = await client.folders.move({
      folderId: campaigns.id,
      parentId: product.id,
    });
    expect(moved.parentId).toBe(product.id);

    // 9. Move folder to root
    const rootMoved = await client.folders.move({
      folderId: campaigns.id,
      parentId: null,
    });
    expect(rootMoved.parentId).toBeNull();

    // 10. Cycle prevention: create sub-child and try to move parent into child
    const subChild = await client.folders.create({
      name: "Social",
      parentId: campaigns.id,
    });
    await expect(
      client.folders.move({ folderId: campaigns.id, parentId: subChild.id }),
    ).rejects.toMatchObject({
      code: PUBLIC_ERROR_CODES.FOLDER_PARENT_CYCLE.getId(),
    });

    // 11. Delete prevention when folder has children
    await expect(client.folders.delete({ folderId: campaigns.id })).rejects.toMatchObject({
      code: PUBLIC_ERROR_CODES.FOLDER_NOT_EMPTY.getId(),
    });

    // 12. Delete empty subChild succeeds
    await client.folders.delete({ folderId: subChild.id });
    await expect(client.folders.retrieve({ folderId: subChild.id })).rejects.toMatchObject({
      code: PUBLIC_ERROR_CODES.FOLDER_NOT_FOUND.getId(),
    });
  });

  it("waits for decisions like the real client", async () => {
    const client = createClient();
    const pending = await client.assets.create({
      name: "note.txt",
      content: { plainText: "hello", type: "text/plain" },
    });
    await expect(
      client.assets.waitForDecision({ assetId: pending.id, timeoutMs: 0 }),
    ).rejects.toMatchObject({
      code: "sdk/timeout",
      details: { classificationStatus: "processing", moderationDecision: null },
    });

    const decidedClient = createClient({
      moderate: ({ trigger }) => (trigger === "upload" ? "failed" : "pending"),
    });
    const queued = await decidedClient.assets.create({
      name: "image.png",
      content: { base64: `data:image/png;base64,${pngBase64}`, type: "image/png" },
    });
    expect(await decidedClient.assets.waitForDecision({ assetId: queued.id })).toMatchObject({
      id: queued.id,
      upload: { status: "completed" },
      classification: { status: "failed", moderation: { decision: null } },
    });
    await expect(
      decidedClient.assets.waitForDecision({ assetId: "asset_00000000000000000000" }),
    ).rejects.toMatchObject({ code: PUBLIC_ERROR_CODES.ASSET_NOT_FOUND.getId() });
  });

  it("can let timers drive a mock decision wait", async () => {
    const client = createClient({ useTimers: true });
    const asset = await client.assets.create({
      name: "note.txt",
      content: { plainText: "hello", type: "text/plain" },
    });
    const decision = client.assets.waitForDecision({ assetId: asset.id, timeoutMs: 1000 });
    const complete = new Promise<void>((resolve) => {
      setTimeout(() => {
        void client.completeProcessing(asset.id).then(() => resolve());
      }, 10);
    });
    await Promise.all([
      complete,
      expect(decision).resolves.toMatchObject({
        classification: { moderation: { decision: "allowed" } },
      }),
    ]);
  });

  it("waits for decisions with a signal, and stops when it aborts", async () => {
    const client = createClient({ moderate: () => "blocked" });
    const asset = await client.assets.create({
      name: "image.png",
      content: { base64: `data:image/png;base64,${pngBase64}`, type: "image/png" },
    });
    const live = new AbortController();
    expect(
      await client.assets.waitForDecision({ assetId: asset.id, signal: live.signal }),
    ).toMatchObject({ id: asset.id, classification: { moderation: { decision: "blocked" } } });

    const waiting = createClient();
    const pending = await waiting.assets.create({
      name: "note.txt",
      content: { plainText: "hello", type: "text/plain" },
    });
    const aborted = new AbortController();
    aborted.abort();
    await expect(
      waiting.assets.waitForDecision({ assetId: pending.id, signal: aborted.signal }),
    ).rejects.toMatchObject({ code: "sdk/cancelled" });
  });

  it("retries failed assets, and only failed ones", async () => {
    const client = createClient({
      moderate: ({ trigger }) => (trigger === "upload" ? "failed" : "pending"),
    });
    const asset = await client.assets.create({
      name: "image.png",
      content: { base64: `data:image/png;base64,${pngBase64}`, type: "image/png" },
    });
    expect(asset.classification.status).toBe("failed");
    expect(asset.classification.failureReason).toBe("processing-error");
    expect(asset.content.status).toBe("stored");

    const retried = await client.assets.retry({ assetId: asset.id });
    expect(retried.classification.status).toBe("processing");
    expect(retried.classification.failureReason).toBeNull();
    expect(retried.classification.moderation.decision).toBe(null);
    await expect(client.assets.retry({ assetId: asset.id })).rejects.toMatchObject({
      code: PUBLIC_ERROR_CODES.ASSET_NOT_RETRYABLE.getId(),
    });
    await expect(
      client.assets.retry({ assetId: "asset_00000000000000000000" }),
    ).rejects.toMatchObject({ code: PUBLIC_ERROR_CODES.ASSET_NOT_FOUND.getId() });
  });

  it("refuses to retry a failed asset whose content was removed", async () => {
    const client = createClient({
      moderate: ({ trigger }) => (trigger === "upload" ? "failed" : "pending"),
    });
    const asset = await client.assets.create({
      name: "image.png",
      content: { base64: `data:image/png;base64,${pngBase64}`, type: "image/png" },
    });
    await client.assets.removeContent({ assetId: asset.id });
    await expect(client.assets.retry({ assetId: asset.id })).rejects.toMatchObject({
      code: PUBLIC_ERROR_CODES.ASSET_CONTENT_UNAVAILABLE.getId(),
    });
  });

  it("removes content but keeps the record, and deletes assets", async () => {
    const client = createClient({ now: () => 1_700_000_000_000 });
    const asset = await client.assets.classify({
      name: "image.png",
      content: { base64: `data:image/png;base64,${pngBase64}`, type: "image/png" },
      processingOptions: { retainContent: true },
    });
    expect(asset.content.status).toBe("stored");
    expect((await client.cdn.serve({ assetId: asset.id })).status).toBe(200);

    const removed = await client.assets.removeContent({ assetId: asset.id });
    expect(removed.id).toBe(asset.id);
    expect(removed.classification.moderation.decision).toBe("allowed");
    expect(removed.content).toMatchObject({
      status: "removed",
      removalReason: "requested",
      updatedAt: 1_700_000_000_000,
    });
    const served = await client.cdn.serve({ assetId: asset.id });
    expect([served.status, (await served.json()).code]).toEqual([404, "asset/not-found"]);
    expect((await client.assets.retrieve({ assetId: asset.id })).content.removalReason).toBe(
      "requested",
    );

    // The first deletion moves the asset into the trash; `permanent` deletes it for good from there.
    await client.assets.delete({ assetId: asset.id });
    // A trashed asset acts as deleted unless it's asked for with `includeTrashed`.
    await expect(client.assets.retrieve({ assetId: asset.id })).rejects.toMatchObject({
      code: PUBLIC_ERROR_CODES.ASSET_NOT_FOUND.getId(),
    });
    expect(
      (await client.assets.retrieve({ assetId: asset.id, includeTrashed: true })).trashedAt,
    ).toBe(1_700_000_000_000);
    await client.assets.delete({ assetId: asset.id, permanent: true });
    await expect(client.assets.retrieve({ assetId: asset.id })).rejects.toMatchObject({
      code: PUBLIC_ERROR_CODES.ASSET_NOT_FOUND.getId(),
    });
    await expect(client.assets.delete({ assetId: asset.id })).rejects.toMatchObject({
      code: PUBLIC_ERROR_CODES.ASSET_NOT_FOUND.getId(),
    });
    await expect(client.assets.removeContent({ assetId: "" })).rejects.toMatchObject({
      code: "sdk/invalid-argument",
    });
  });

  it("moves assets between folders and to root, and enforces empty folder deletion", async () => {
    let idCounter = 100;
    const client = createClient({
      createId: (prefix) => `${prefix}_${String(idCounter++).padStart(20, "0")}`,
    });

    const folder = await client.folders.create({ name: "Assets Folder" });

    // Create an asset
    const asset = await client.assets.create({
      name: "image.png",
      content: {
        base64: `data:image/png;base64,${pngBase64}`,
        type: "image/png",
      },
    });
    expect(asset.folderId).toBeNull();

    // Move asset into folder
    const movedAsset = await client.assets.move({
      assetId: asset.id,
      folderId: folder.id,
    });
    expect(movedAsset.folderId).toBe(folder.id);

    // Verify folder cannot be deleted while containing asset
    await expect(client.folders.delete({ folderId: folder.id })).rejects.toMatchObject({
      code: PUBLIC_ERROR_CODES.FOLDER_NOT_EMPTY.getId(),
    });

    // Move asset back to root
    const rootAsset = await client.assets.move({
      assetId: asset.id,
      folderId: null,
    });
    expect(rootAsset.folderId).toBeNull();

    // Now folder can be deleted
    await client.folders.delete({ folderId: folder.id });

    // Attempting to move asset to deleted/nonexistent folder fails
    await expect(
      client.assets.move({ assetId: asset.id, folderId: folder.id }),
    ).rejects.toMatchObject({
      code: PUBLIC_ERROR_CODES.FOLDER_NOT_FOUND.getId(),
    });

    // Attempting to move nonexistent asset fails
    await expect(
      client.assets.move({ assetId: "asset_00000000999999999999", folderId: null }),
    ).rejects.toMatchObject({
      code: PUBLIC_ERROR_CODES.ASSET_NOT_FOUND.getId(),
    });
  });

  it("accepts and validates the same configuration as the real client", () => {
    const client = new MockCalmLensServerClient({
      apiKey,
      projectId,
      baseUrl: "http://localhost:6130/v1",
      cdnBaseUrl: "https://cdn.test/v1/",
      timeoutMs: 5_000,
    });
    expect(client.cdn.getAssetUrl({ assetId: "a" })).toBe(
      `https://cdn.test/v1/assets/${projectId}/a/rendered`,
    );
    for (const invalid of [
      { apiKey: "" },
      { projectId: "" },
      { timeoutMs: 0 },
      { baseUrl: "not a url" },
      { cdnBaseUrl: "mock:/no" },
    ]) {
      expect(() => new MockCalmLensServerClient({ apiKey, projectId, ...invalid })).toThrow(
        CalmLensError,
      );
      expect(() => new CalmLensServerClient({ apiKey, projectId, ...invalid })).toThrow(
        CalmLensError,
      );
    }
  });

  it("simulates transport errors and timeouts like the real client throws them", async () => {
    const client = createClient();
    client.failNextRequest();
    const transportError = await client.text
      .classify({ text: "hello" })
      .catch((error: unknown) => error);
    expect(transportError).toBeInstanceOf(CalmLensError);
    expect(transportError).toMatchObject({ code: "sdk/transport-error" });
    expect((transportError as Error).cause).toBeInstanceOf(TypeError);

    client.failNextRequest("timeout", { operation: "assets.retrieve" });
    const asset = await client.text.classify({ text: "hello" });
    const timeout = await client.assets
      .retrieve({ assetId: asset.id })
      .catch((error: unknown) => error);
    expect(timeout).toMatchObject({ code: "sdk/timeout" });
    expect((timeout as Error).cause).toMatchObject({ name: "TimeoutError" });

    const custom = new CalmLensError({ id: "rate-limit/exceeded" }, { status: 429 });
    client.failNextRequest(custom);
    client.failNextRequest("transport-error");
    await expect(client.events.list()).rejects.toBe(custom);
    await expect(client.folders.list()).rejects.toMatchObject({ code: "sdk/transport-error" });
    await expect(client.assets.retrieve({ assetId: asset.id })).resolves.toMatchObject({
      id: asset.id,
    });
    expect((await client.assets.list({})).items).toHaveLength(1);
  });

  it("retries like the real client when maxRetries is set, without waiting out the backoff", async () => {
    const client = new MockCalmLensServerClient({ apiKey, projectId, maxRetries: 2 });
    const asset = await client.text.classify({ text: "hello" });
    client.failNextRequest();
    client.failNextRequest("timeout");
    const started = Date.now();
    await expect(client.assets.retrieve({ assetId: asset.id })).resolves.toMatchObject({
      id: asset.id,
    });
    // Real backoff would wait at least 250 ms before each of the two retries.
    expect(Date.now() - started).toBeLessThan(250);
    expect(client.callsTo("assets.retrieve").map(({ status }) => status)).toEqual([
      undefined,
      undefined,
      200,
    ]);
  });

  it("keeps maxRetries at 0 when it is passed as undefined", async () => {
    const client = new MockCalmLensServerClient({ apiKey, projectId, maxRetries: undefined });
    const asset = await client.text.classify({ text: "hello" });
    client.failNextRequest("timeout");
    await expect(client.assets.retrieve({ assetId: asset.id })).rejects.toMatchObject({
      code: "sdk/timeout",
    });
    expect(client.callsTo("assets.retrieve")).toHaveLength(1);
  });

  it("refuses a mock API key grant the API doesn't accept, naming it", () => {
    let error: unknown;
    try {
      createMockApiKey([
        {
          actions: ["assets:read", "assets:fly" as "assets:read"],
          folderId: null,
          includeSubfolders: true,
        },
      ]);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(CalmLensError);
    expect(error).toMatchObject({
      code: "sdk/invalid-argument",
      details: { path: [0, "actions", 1] },
    });
  });

  it("records each request with the method that sent it and the status it got", async () => {
    const client = createClient();
    const moderated = await client.text.classify({ text: "hello", externalId: "comment-1" });
    await client.assets.waitForDecision({ assetId: moderated.id });
    const lens = {
      identifier: "thumb",
      name: "Thumb",
      type: "imageTransform",
      active: true,
    } as const;
    await client.lenses.ensure({ lenses: [lens] });
    // The lens cache answers this one without a request.
    await client.lenses.ensure({ lenses: [lens] });
    const { nextCursor } = await client.events.list();
    await client.events.list({ cursor: nextCursor, pageSize: 10 });
    await client.folders.create({ name: "Inbox" });
    await client.folders.retrieve({ folderId: "fldr_00000000000000000000" }).catch(() => undefined);

    expect(
      client.calls.map(({ operation, method, path, status }) => [operation, method, path, status]),
    ).toEqual([
      ["text.classify", "POST", `/projects/${projectId}/assets`, 200],
      ["assets.retrieve", "GET", `/assets/${moderated.id}`, 200],
      ["lenses.ensure", "PUT", `/projects/${projectId}/lenses`, 200],
      ["events.list", "GET", `/projects/${projectId}/events`, 200],
      ["events.list", "GET", `/projects/${projectId}/events`, 200],
      ["folders.create", "POST", `/projects/${projectId}/folders`, 201],
      ["folders.retrieve", "GET", "/folders/fldr_00000000000000000000", 404],
    ]);
    const [classify] = client.callsTo("text.classify");
    expect(classify).toMatchObject({
      query: { wait: "true" },
      // A text asset is named after its external ID when no name is given.
      body: {
        name: "comment-1",
        externalId: "comment-1",
        content: { plainText: "hello", type: "text/plain" },
      },
    });
    expect(client.callsTo("assets.waitForDecision").map(({ path }) => path)).toEqual([
      `/assets/${moderated.id}`,
    ]);
    // Each check asks the API to hold its answer until the decision, for at most 30 seconds.
    expect(client.callsTo("assets.waitForDecision")[0]?.query).toEqual({
      waitFor: "decision",
      waitTimeout: "30",
    });
    expect(client.callsTo("lenses.ensure")).toHaveLength(1);
    expect(client.callsTo("events.list")[1]?.query).toEqual({ cursor: nextCursor, pageSize: "10" });
    expect(client.callsTo("folders.create")[0]?.body).toEqual({ name: "Inbox" });
  });

  it("updates assets like the real client", async () => {
    const client = createClient();
    const asset = await client.assets.create({ name: "site", url: "https://example.com" });
    const updated = await client.assets.update({
      assetId: asset.id,
      name: "renamed",
      visibility: "public",
    });
    expect(updated).toMatchObject({ id: asset.id, name: "renamed", visibility: "public" });
    expect((await client.assets.retrieve({ assetId: asset.id })).name).toBe("renamed");
    await expect(
      client.assets.update({ assetId: "asset_00000000000000000000", name: "x" }),
    ).rejects.toMatchObject({
      code: PUBLIC_ERROR_CODES.ASSET_NOT_FOUND.getId(),
    });
  });
});

describe("MockCalmLensAppClient", () => {
  const png = { base64: pngBase64, type: "image/png" } as const;
  const PRESET = "upl_4Lk8Qw2Xm9Rt5Vb3Nc7P";
  const photo = { data: new Blob([new Uint8Array([1, 2, 3])]), type: "image/png" };
  const codeOf = async (run: () => Promise<unknown>) =>
    run().then(
      () => undefined,
      (error: CalmLensError) => error.code,
    );

  it("keeps maxRetries at 0 when it is passed as undefined", async () => {
    const app = new MockCalmLensAppClient({ uploaderId: PRESET, maxRetries: undefined });
    const upload = await app.assets.create({ name: "photo.png", content: photo });
    app.server.failNextRequest("timeout");
    await expect(app.assets.retrieve({ assetId: upload.id })).rejects.toMatchObject({
      code: "sdk/timeout",
    });
  });

  it("stores uploads in its server mock, which serves them from the CDN", async () => {
    const app = new MockCalmLensAppClient({
      uploaderId: PRESET,
      mockOptions: {
        moderate: ({ asset }) => (asset.name.includes("bad") ? "blocked" : "allowed"),
      },
    });
    const good = await app.assets.create({ name: "good.png", content: photo });
    const bad = await app.assets.create({ name: "bad.png", content: photo });

    expect([good, bad].map((upload) => upload.classification.moderation?.decision)).toEqual([
      "allowed",
      "blocked",
    ]);
    expect(
      (await app.assets.retrieve({ assetId: good.id })).classification.moderation?.decision,
    ).toBe("allowed");
    const served = await app.server.cdn.serve({ assetId: good.id });
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    expect((await app.server.cdn.serve({ assetId: bad.id })).status).toBe(403);
    // A public asset's placeholder stands in for it, blocked or not.
    const placeholder = await app.server.cdn.serve({ assetId: bad.id, resource: "placeholder" });
    expect(placeholder.status).toBe(200);
    expect(placeholder.headers.get("content-type")).toBe("image/png");
    const blockedUrl = app.server.cdn.getAssetUrl({ assetId: bad.id });
    await expect(app.server.cdn.getAssetInfo(blockedUrl)).rejects.toMatchObject({
      code: "asset/not-available",
    });
  });

  it("refuses mock uploader keys an uploader definition doesn't take, naming them", () => {
    const create = (uploader: Record<string, unknown>) => () =>
      new MockCalmLensAppClient({ uploaderId: PRESET, mockOptions: { uploader } });
    // 0.28.1's names, which the mock would otherwise ignore.
    expect(create({ requireToken: true, access: "token", showDecisions: false })).toThrow(
      expect.objectContaining({
        code: "sdk/invalid-argument",
        details: { options: ["requireToken", "showDecisions"] },
      }),
    );
    expect(create({ retainContent: false })).toThrow(
      expect.objectContaining({
        code: "sdk/invalid-argument",
        details: { options: ["retainContent"] },
      }),
    );
    expect(create({ access: "token", processingOptions: { retainContent: false } })).not.toThrow();
  });

  it("applies the uploader's token, type and size rules with the API's error codes", async () => {
    const app = new MockCalmLensAppClient({
      uploaderId: PRESET,
      mockOptions: {
        uploader: { access: "token", allowedContentTypes: ["image/*"], maxSizeInBytes: 2 },
      },
    });
    expect(await codeOf(() => app.assets.create({ name: "a.png", content: photo }))).toBe(
      "client-token/required",
    );
    const { token: testToken } = await app.server.clientTokens.sign({
      upload: { uploaderId: PRESET, singleUse: false },
    });
    const withToken = new MockCalmLensAppClient({
      uploaderId: PRESET,
      token: testToken,
      mockOptions: {
        server: app.server,
        uploader: { allowedContentTypes: ["image/*"], maxSizeInBytes: 2 },
      },
    });
    expect(await codeOf(() => withToken.assets.create({ name: "a.png", content: photo }))).toBe(
      "upload/too-large",
    );
    expect(
      await codeOf(() =>
        withToken.assets.create({
          name: "a.txt",
          content: { plainText: "hi", type: "text/plain" },
        }),
      ),
    ).toBe("upload/unsupported-type");
  });

  it("gives an upload the external ID and author its token was signed for, as the API does", async () => {
    const server = new MockCalmLensAppClient({ uploaderId: PRESET }).server;
    const { token } = await server.clientTokens.sign({
      upload: { uploaderId: PRESET, externalId: "post-1" },
      author: { id: "user-7" },
    });
    const app = new MockCalmLensAppClient({
      uploaderId: PRESET,
      token,
      mockOptions: { server },
    });
    const upload = await app.assets.create({ name: "a.png", content: photo });
    expect(await server.assets.retrieve({ assetId: upload.id })).toMatchObject({
      externalId: "post-1",
      authorId: "user-7",
    });
    // A token without one leaves the upload without an external ID.
    const { token: plain } = await server.clientTokens.sign({ upload: { uploaderId: PRESET } });
    const unnamed = await new MockCalmLensAppClient({
      uploaderId: PRESET,
      token: plain,
      mockOptions: { server },
    }).assets.create({ name: "b.png", content: photo });
    expect((await server.assets.retrieve({ assetId: unnamed.id })).externalId).toBeNull();
  });

  it("adds a browser upload to the bundle its token was signed for, as the API does", async () => {
    const server = new MockCalmLensAppClient({ uploaderId: PRESET }).server;
    const bundle = await server.assets.create({ type: "bundle", name: "Post", authorId: "user-7" });
    const { token } = await server.clientTokens.sign({
      upload: { uploaderId: PRESET, parentId: bundle.id },
    });
    const app = new MockCalmLensAppClient({ uploaderId: PRESET, token, mockOptions: { server } });
    const subAsset = await app.assets.create({ name: "a.png", content: photo });
    expect(await server.assets.retrieve({ assetId: subAsset.id })).toMatchObject({
      parentId: bundle.id,
      authorId: "user-7",
      visibility: bundle.visibility,
    });
    expect((await server.assets.completeBundle({ assetId: bundle.id })).bundle?.status).toBe(
      "completed",
    );
    // A token for a completed bundle adds no more sub-assets.
    const { token: late } = await server.clientTokens.sign({
      upload: { uploaderId: PRESET, parentId: bundle.id },
    });
    expect(
      await codeOf(() =>
        new MockCalmLensAppClient({
          uploaderId: PRESET,
          token: late,
          mockOptions: { server },
        }).assets.create({ name: "b.png", content: photo }),
      ),
    ).toBe("bundle/closed");
  });

  it("gives a bundle an hour to be completed", async () => {
    const bundle = await createClient().assets.create({ type: "bundle", name: "Post" });
    expect(bundle.bundle?.expiresAt).toBe(1_700_000_000_000 + 60 * 60 * 1000);
  });

  it("lets a signed token upload one asset, as the API does", async () => {
    const server = new MockCalmLensAppClient({ uploaderId: PRESET }).server;
    const { token } = await server.clientTokens.sign({ upload: { uploaderId: PRESET } });
    const app = new MockCalmLensAppClient({
      uploaderId: PRESET,
      token,
      mockOptions: { server, uploader: { access: "token", allowedContentTypes: ["image/*"] } },
    });
    // A failed upload leaves the token unused.
    expect(
      await codeOf(() =>
        app.assets.create({ name: "a.txt", content: { plainText: "hi", type: "text/plain" } }),
      ),
    ).toBe("upload/unsupported-type");
    const upload = await app.assets.create({ name: "a.png", content: photo });
    expect((await server.assets.retrieve({ assetId: upload.id })).name).toBe("a.png");
    expect(await codeOf(() => app.assets.create({ name: "b.png", content: photo }))).toBe(
      "client-token/used",
    );
    // The token signed for an external ID is used up too, rather than refused as a duplicate.
    const { token: named } = await server.clientTokens.sign({
      upload: { uploaderId: PRESET, externalId: "post-2" },
    });
    const namedApp = new MockCalmLensAppClient({
      uploaderId: PRESET,
      token: named,
      mockOptions: { server },
    });
    await namedApp.assets.create({ name: "c.png", content: photo });
    expect(await codeOf(() => namedApp.assets.create({ name: "d.png", content: photo }))).toBe(
      "client-token/used",
    );
    // Signing rejects lifetimes over an hour.
    expect(
      await codeOf(() =>
        server.clientTokens.sign({
          upload: { uploaderId: PRESET },
          expiresIn: 7200,
        }),
      ),
    ).toBe("sdk/invalid-argument");
  });

  it("runs the features the uploader's processing options turn on", async () => {
    const face = { box: { left: 0.2, top: 0.2, width: 0.3, height: 0.3 }, confidence: 0.9 };
    const app = new MockCalmLensAppClient({
      uploaderId: PRESET,
      mockOptions: {
        moderate: () => mockDecision("allowed").withFaceDetection([face]),
        uploader: { processingOptions: { features: { faceDetection: { enabled: true } } } },
      },
    });
    const upload = await app.assets.create({ name: "a.png", content: photo });
    const asset = await app.server.assets.retrieve({ assetId: upload.id });
    expect(asset.classification.faceDetection).toEqual({ status: "evaluated", faces: [face] });
  });

  it("hides decisions when the uploader doesn't reveal them, and checks only its own uploads", async () => {
    const app = new MockCalmLensAppClient({
      uploaderId: PRESET,
      mockOptions: { moderate: () => "allowed", uploader: { revealDecision: false } },
    });
    const upload = await app.assets.create({ name: "a.png", content: photo });
    // Its processing state shows, without the moderation decision.
    expect(upload.classification).toEqual({ status: "completed", failureReason: null });
    const other = new MockCalmLensAppClient({
      uploaderId: PRESET,
      mockOptions: { server: app.server },
    });
    expect(await codeOf(() => other.assets.retrieve({ assetId: upload.id }))).toBe(
      "asset/not-found",
    );
  });

  it("applies an uploader ensured on mockOptions.server automatically", async () => {
    const face = { box: { left: 0.2, top: 0.2, width: 0.3, height: 0.3 }, confidence: 0.9 };
    const server = createClient(
      { moderate: () => mockDecision("allowed").withFaceDetection([face]) },
      createMockApiKey([
        {
          actions: ["uploaders:write", "assets:read"],
          folderId: null,
          includeSubfolders: true,
        },
      ]),
    );
    const {
      uploaders: [ensured],
    } = await server.uploaders.ensure({
      uploaders: [
        {
          key: "profile-photos",
          name: "Profile photos",
          access: "token",
          visibility: "private",
          processingOptions: { features: { faceDetection: { enabled: true } } },
        },
      ],
    });

    const withoutToken = new MockCalmLensAppClient({
      uploaderId: ensured!.id,
      mockOptions: { server },
    });
    expect(await codeOf(() => withoutToken.assets.create({ name: "a.png", content: photo }))).toBe(
      "client-token/required",
    );

    const { token } = await server.clientTokens.sign({
      upload: { uploaderId: ensured!.id, externalId: "profile-1" },
    });
    const withToken = new MockCalmLensAppClient({
      uploaderId: ensured!.id,
      token,
      mockOptions: { server },
    });
    const upload = await withToken.assets.create({ name: "a.png", content: photo });
    const stored = await server.assets.retrieve({ assetId: upload.id });
    expect(stored.visibility).toBe("private");
    expect(stored.classification.faceDetection).toEqual({ status: "evaluated", faces: [face] });
  });

  it("files browser uploads in the project default folder", async () => {
    const server = createClient({
      createId: undefined,
      moderate: ({ asset }) => (asset.name.startsWith("blocked") ? "blocked" : "allowed"),
    });
    const folder = await server.folders.create({ name: "Visitors" });
    await server.projects.updateSettings({
      settings: { origins: [], defaultFolderId: folder.id },
    });
    const {
      uploaders: [uploader],
    } = await server.uploaders.ensure({
      uploaders: [{ key: "photos", name: "Photos", access: "anyone", dailyUploadLimit: 10 }],
    });
    const app = new MockCalmLensAppClient({ uploaderId: uploader!.id, mockOptions: { server } });
    const upload = await app.assets.create({ name: "a.png", content: photo });
    expect(await server.assets.retrieve({ assetId: upload.id })).toMatchObject({
      uploaderId: uploader!.id,
      folderId: folder.id,
    });
  });
  it("refuses a review request for an asset under a safety hold with asset/held", async () => {
    const client = createClient();
    const asset = await client.assets.classify({
      name: "held.png",
      content: png,
      processingOptions: { retainContent: true },
    });
    const stored = (await client.databaseStorage.getAsset(asset.id))!;
    await client.databaseStorage.updateAsset({
      ...stored,
      content: { ...stored.content, safetyHold: { placedAt: 1, reason: "csam-suspected" } },
    } as never);
    const error = await client.assets.requestReview({ assetId: asset.id }).catch((e) => e);
    expect(error).toMatchObject({ code: "asset/held", status: 423, details: { hold: "safety" } });
    const after = (await client.databaseStorage.getAsset(asset.id))!;
    expect(after.classification.moderation.pendingReview).toBeNull();
  });

  it("stops waitForDecision at the call's deadlineMs on the mock's clock", async () => {
    const client = createClient();
    const asset = await client.assets.create({ name: "queued.png", content: png });
    const error = await client.assets
      .waitForDecision({ assetId: asset.id, timeoutMs: 60_000 }, { deadlineMs: 2_000 })
      .catch((e) => e);
    expect(error).toMatchObject({ code: "sdk/timeout", details: { assetId: asset.id } });
    // Checks at 0, 500 and 1250 ms; the next would start at 2375 ms, after the deadline.
    expect(client.callsTo("assets.waitForDecision")).toHaveLength(3);
  });
});

describe("mockDecision qualifiers", () => {
  it("accepts the qualifiers every test input signal declares, so a mock can stand for it", () => {
    const signals = [...getImageTestCategories(), "violence.graphic"] as const;
    const declared = signals.flatMap((signal) =>
      (["text", "image"] as const).flatMap((kind) => testInputForSignal(signal, kind).instances),
    );
    expect(declared.some(({ qualifiers }) => qualifiers?.includes("harassment-abuse"))).toBe(true);
    for (const { category, qualifiers = [] } of declared) {
      expect(() =>
        mockDecision("blocked").flag(
          category,
          0.9,
          Object.fromEntries(qualifiers.map((qualifier) => [qualifier, 0.9])),
        ),
      ).not.toThrow();
    }
  });

  it("refuses a qualifier its category doesn't have with the same details as a test input", () => {
    // `harassment.insult` is a test input signal; the qualifier it declares is harassment-abuse.
    expect(() =>
      mockDecision("blocked").flag("harassment", 0.93, { "harassment-insult": 0.91 }),
    ).toThrow(
      expect.objectContaining({
        code: "sdk/invalid-argument",
        details: {
          category: "harassment",
          qualifier: "harassment-insult",
          reason: "unknown-qualifier",
          allowed: expect.arrayContaining(["harassment-abuse", "harassment-threat"]),
        },
      }),
    );
  });
});

describe("MockCalmLensServerClient trash, versions and batch edits", () => {
  const counterClient = (
    mockOptions: ConstructorParameters<typeof MockCalmLensServerClient>[0]["mockOptions"] = {},
  ) => {
    let next = 0;
    return createClient({
      createId: (prefix) => `${prefix}_${String(next++).padStart(20, "0")}`,
      ...mockOptions,
    });
  };
  const upload = (
    client: MockCalmLensServerClient,
    options: { name: string; externalId?: string; overwrite?: boolean },
  ) =>
    client.assets.classify({
      ...options,
      content: { base64: pngBase64, type: "image/png" },
      processingOptions: { retainContent: true },
    });
  const listedIds = async (client: MockCalmLensServerClient, trashed?: boolean) =>
    (await client.assets.list(trashed === undefined ? {} : { trashed })).items.map(
      (asset) => asset.id,
    );
  const eventsOf = async (client: MockCalmLensServerClient, types: string[]) =>
    (await client.events.list({ since: 0, pageSize: 100, types: types as never })).items;

  it("moves a deleted asset into the trash, restores it, and deletes it for good from there", async () => {
    const client = counterClient();
    const kept = await upload(client, { name: "kept.png" });
    const asset = await upload(client, { name: "binned.png" });

    await client.assets.delete({ assetId: asset.id });
    // A trashed asset acts as deleted unless it's asked for with `includeTrashed`.
    await expect(client.assets.retrieve({ assetId: asset.id })).rejects.toMatchObject({
      code: PUBLIC_ERROR_CODES.ASSET_NOT_FOUND.getId(),
    });
    expect(
      (await client.assets.retrieve({ assetId: asset.id, includeTrashed: true })).trashedAt,
    ).toBe(1_700_000_000_000);
    expect(await listedIds(client)).toEqual([kept.id]);
    expect(await listedIds(client, true)).toEqual([asset.id]);
    expect((await client.cdn.serve({ assetId: asset.id })).status).toBe(404);

    const restored = await client.assets.restore({ assetId: asset.id });
    expect(restored.trashedAt).toBeNull();
    expect((await listedIds(client)).sort()).toEqual([kept.id, asset.id].sort());
    expect(await listedIds(client, true)).toEqual([]);
    expect((await client.cdn.serve({ assetId: asset.id })).status).toBe(200);
    await expect(client.assets.restore({ assetId: asset.id })).rejects.toMatchObject({
      code: PUBLIC_ERROR_CODES.ASSET_NOT_TRASHED.getId(),
      status: 409,
    });

    await client.assets.delete({ assetId: asset.id });
    // A second deletion finds nothing: the trashed asset acts as deleted and stays in the trash.
    await expect(client.assets.delete({ assetId: asset.id })).rejects.toMatchObject({
      code: PUBLIC_ERROR_CODES.ASSET_NOT_FOUND.getId(),
    });
    expect(await listedIds(client, true)).toEqual([asset.id]);
    await client.assets.delete({ assetId: asset.id, permanent: true });
    await expect(
      client.assets.retrieve({ assetId: asset.id, includeTrashed: true }),
    ).rejects.toMatchObject({
      code: PUBLIC_ERROR_CODES.ASSET_NOT_FOUND.getId(),
    });
    const events = await eventsOf(client, ["asset.trashed", "asset.restored", "asset.deleted"]);
    expect(events.map((event) => [event.type, event.resource?.id])).toEqual([
      ["asset.trashed", asset.id],
      ["asset.restored", asset.id],
      ["asset.trashed", asset.id],
      ["asset.deleted", asset.id],
    ]);
    expect(events[0]!.facts).toContainEqual({ key: "asset-type", value: "image" });
  });

  it("refuses an asset update with a field the API doesn't take", async () => {
    const client = counterClient();
    const asset = await upload(client, { name: "strict.png" });
    const { baseUrl } = client.toJSON();
    const response = await client.fetchCdn(`${baseUrl}/assets/${asset.id}`, {
      method: "PATCH",
      headers: { "x-api-key": apiKey, "content-type": "application/json" },
      body: JSON.stringify({ name: "renamed.png", processingOptions: { retainContent: true } }),
    });
    const body = await response.json();
    expect([response.status, body.code]).toEqual([400, "validation/invalid-request"]);
    expect(body.details.issues.map((issue: { code: string }) => issue.code)).toEqual([
      "validation/unknown-field",
    ]);
    expect((await client.assets.retrieve({ assetId: asset.id })).name).toBe("strict.png");
  });

  it("deletes at once in a project that keeps no trash", async () => {
    const client = counterClient();
    await client.projects.updateSettings({ settings: { trashRetentionDays: 0 } });
    const asset = await upload(client, { name: "gone.png" });

    await client.assets.delete({ assetId: asset.id });
    await expect(client.assets.retrieve({ assetId: asset.id })).rejects.toMatchObject({
      code: PUBLIC_ERROR_CODES.ASSET_NOT_FOUND.getId(),
    });
    expect(
      (await eventsOf(client, ["asset.trashed", "asset.deleted"])).map((event) => event.type),
    ).toEqual(["asset.deleted"]);
  });

  it("moves the external ID to an approved overwrite and lists versions newest first", async () => {
    const client = counterClient();
    const first = await upload(client, { name: "v1.png", externalId: "post-1" });
    const second = await upload(client, { name: "v2.png", externalId: "post-1", overwrite: true });
    const third = await upload(client, { name: "v3.png", externalId: "post-1", overwrite: true });

    expect(third).toMatchObject({
      externalId: "post-1",
      versionExternalId: "post-1",
      previousAssetId: second.id,
      replacedByAssetId: null,
    });
    expect(await client.assets.retrieve({ assetId: first.id })).toMatchObject({
      externalId: null,
      versionExternalId: "post-1",
      previousAssetId: null,
      replacedByAssetId: second.id,
    });
    expect((await client.assets.retrieveByExternalId({ externalId: "post-1" })).id).toBe(third.id);
    expect(await listedIds(client)).toEqual([third.id]);

    const versions = await client.assets.listVersions({ assetId: first.id });
    expect(versions.items.map((asset) => asset.id)).toEqual([third.id, second.id, first.id]);
    const paged: string[] = [];
    for await (const version of client.assets.listVersions({ assetId: second.id, pageSize: 1 })) {
      paged.push(version.id);
    }
    expect(paged).toEqual([third.id, second.id, first.id]);

    const replaced = await eventsOf(client, ["asset.replaced"]);
    expect(replaced.map((event) => event.resource?.id)).toEqual([first.id, second.id]);
    expect(replaced[0]!.facts).toContainEqual({
      key: "replaced-by-asset-id",
      value: second.id,
      url: `https://calmlens.com/go/asset/${second.id}`,
    });
  });

  it("leaves the external ID with the earlier asset until a blocked overwrite is allowed", async () => {
    const client = counterClient({
      moderate: ({ asset }) => (asset.name === "blocked.png" ? "blocked" : "allowed"),
    });
    const first = await upload(client, { name: "v1.png", externalId: "post-1" });
    const blocked = await upload(client, {
      name: "blocked.png",
      externalId: "post-1",
      overwrite: true,
    });

    expect(blocked).toMatchObject({
      externalId: null,
      versionExternalId: "post-1",
      previousAssetId: null,
    });
    expect((await client.assets.retrieveByExternalId({ externalId: "post-1" })).id).toBe(first.id);
    expect(
      (await client.assets.listVersions({ assetId: first.id })).items.map((asset) => asset.id),
    ).toEqual([first.id]);

    const allowed = await client.decide(blocked.id, "allowed");
    expect(allowed).toMatchObject({ externalId: "post-1", previousAssetId: first.id });
    expect((await client.assets.retrieveByExternalId({ externalId: "post-1" })).id).toBe(
      blocked.id,
    );
  });

  it("refuses an overwrite without an external ID, and a held external ID without overwrite", async () => {
    const client = counterClient();
    const first = await upload(client, { name: "v1.png", externalId: "post-1" });
    await expect(upload(client, { name: "v2.png", overwrite: true })).rejects.toMatchObject({
      code: PUBLIC_ERROR_CODES.VALIDATION_INVALID_REQUEST.getId(),
      details: { field: "overwrite" },
    });
    await expect(upload(client, { name: "v2.png", externalId: "post-1" })).rejects.toMatchObject({
      code: PUBLIC_ERROR_CODES.ASSET_DUPLICATE_EXTERNAL_ID.getId(),
      details: { assetId: first.id },
    });
  });

  it("gives simultaneous uploads of one external ID the same asset with returnExisting", async () => {
    const client = counterClient();
    const assets = await Promise.all(
      ["a.png", "b.png", "c.png"].map((name) =>
        upload(client, { name, externalId: "photo-1", returnExisting: true }),
      ),
    );
    expect(new Set(assets.map(({ id }) => id)).size).toBe(1);
    expect((await client.assets.list({})).items).toHaveLength(1);

    const clashes = await Promise.allSettled(
      ["d.png", "e.png"].map((name) => upload(client, { name, externalId: "photo-2" })),
    );
    expect(clashes.map(({ status }) => status)).toEqual(["fulfilled", "rejected"]);
  });

  it("tags, moves, edits metadata, trashes and restores assets in batches", async () => {
    const client = counterClient();
    const folder = await client.folders.create({ name: "Archive" });
    const one = await client.assets.classify({
      name: "one.txt",
      content: { plainText: "one" },
      tags: ["keep", "old"],
      metadata: { author: "Ann", draft: true },
    });
    const two = await client.assets.classify({ name: "two.txt", content: { plainText: "two" } });
    const assetIds = [one.id, two.id];

    await client.assets.batch({ assetIds, operation: "add-tags", tags: ["new"] });
    await client.assets.batch({ assetIds, operation: "remove-tags", tags: ["old"] });
    await client.assets.batch({ assetIds, operation: "move", folderId: folder.id });
    await client.assets.batch({
      assetIds: [one.id],
      operation: "update-metadata",
      metadata: { draft: null, author: "Bo" },
    });
    expect(await client.assets.retrieve({ assetId: one.id })).toMatchObject({
      tags: ["keep", "new"],
      folderId: folder.id,
      metadata: { author: "Bo" },
    });
    expect(await client.assets.retrieve({ assetId: two.id })).toMatchObject({
      tags: ["new"],
      folderId: folder.id,
    });

    const trashed = await client.assets.batch({ assetIds, operation: "delete" });
    expect(await listedIds(client)).toEqual([]);
    const restored = await client.assets.batch({ assetIds: [two.id], operation: "restore" });
    expect(await listedIds(client)).toEqual([two.id]);
    const events = await eventsOf(client, ["asset.trashed", "asset.restored"]);
    expect(
      events.map((event) => [
        event.type,
        event.resource?.id,
        event.facts.find((fact) => fact.key === "batch-id")?.value,
      ]),
    ).toEqual([
      ["asset.trashed", one.id, trashed.batchId],
      ["asset.trashed", two.id, trashed.batchId],
      ["asset.restored", two.id, restored.batchId],
    ]);
  });

  it("refuses batch edits without their argument, with another's, or into an unknown folder", async () => {
    const client = counterClient();
    const asset = await upload(client, { name: "one.png" });
    const assetIds = [asset.id];
    const refusal = (options: unknown) =>
      client.assets
        .batch(options as never)
        .catch((error: CalmLensError) => [
          error.code,
          (error.details as { issues?: { path: string }[] })?.issues?.[0]?.path,
        ]);

    expect(await refusal({ assetIds, operation: "add-tags" })).toEqual([
      PUBLIC_ERROR_CODES.VALIDATION_INVALID_REQUEST.getId(),
      "tags",
    ]);
    expect(await refusal({ assetIds, operation: "move", folderId: null, tags: ["x"] })).toEqual([
      PUBLIC_ERROR_CODES.VALIDATION_INVALID_REQUEST.getId(),
      "tags",
    ]);
    expect(await refusal({ assetIds, operation: "update-metadata", metadata: [] })).toEqual([
      PUBLIC_ERROR_CODES.VALIDATION_INVALID_REQUEST.getId(),
      "metadata",
    ]);
    expect(
      await refusal({ assetIds, operation: "move", folderId: "fldr_00000000000000000099" }),
    ).toEqual([PUBLIC_ERROR_CODES.FOLDER_NOT_FOUND.getId(), undefined]);
    expect((await client.assets.retrieve({ assetId: asset.id })).folderId).toBeNull();
  });
});

describe("MockCalmLensServerClient project settings", () => {
  it("reads the author rule and signals with their defaults and patches them member by member", async () => {
    const client = createClient();
    const initial = (await client.projects.retrieveSettings()).settings;
    expect([initial.authorRules, initial.authorSignals]).toEqual([
      { enabled: false, strikes: 3, windowDays: 30, status: "watched", durationDays: 7 },
      {
        velocity: {
          enabled: false,
          uploads: 30,
          windowMinutes: 10,
          effect: "watch",
          durationDays: 1,
        },
        repetition: {
          enabled: true,
          copies: 5,
          windowHours: 24,
          acrossAuthors: false,
          effect: "watch",
          durationDays: 7,
        },
      },
    ]);

    const patched = await client.projects.updateSettings({
      settings: {
        authorRules: { enabled: true, strikes: 2 },
        authorSignals: { velocity: { enabled: true, uploads: 5 } },
      },
    });
    expect(patched.settings).toEqual({
      ...initial,
      authorRules: { ...initial.authorRules, enabled: true, strikes: 2 },
      authorSignals: {
        ...initial.authorSignals,
        velocity: { ...initial.authorSignals.velocity, enabled: true, uploads: 5 },
      },
    });

    const cleared = await client.projects.updateSettings({
      settings: { authorRules: null, authorSignals: null },
    });
    expect(cleared.settings).toEqual(initial);
  });
});

describe("MockCalmLensServerClient discussion attachments and import validation", () => {
  it("tracks project discussions.attachments setting and validates import line attachments", async () => {
    const client = createClient({ createId: undefined });
    const settings = await client.projects.updateSettings({
      settings: { origins: [], discussions: { attachments: true } },
    });
    // Made when attachments are first turned on, and kept.
    expect(settings.attachmentUploaderId).toMatch(/^upl_/);
    expect(settings.settings.discussions.attachments).toBe(true);

    const updated = await client.projects.updateSettings({
      settings: { discussions: { attachments: false } },
    });
    expect(updated.settings.discussions.attachments).toBe(false);
    expect(updated.attachmentUploaderId).toBe(settings.attachmentUploaderId);

    const baseLine = {
      id: "imp_1",
      thread: { key: "article-1" },
      author: { id: "user-1", name: "Ada" },
      body: "Hello",
      createdAt: 1_699_000_000_000,
    };
    const imported = await client.discussions.import({
      posts: [
        {
          ...baseLine,
          attachments: [
            { url: "https://example.com/1.png" },
            { url: "http://example.com/2.mp4" },
            { url: "https://example.com/3.jpg" },
            { url: "https://example.com/4.webp" },
          ],
        },
      ],
    });
    expect(imported.imported).toBe(1);

    const [author] = (await client.authors.list()).items;
    const exported = await client.authors.export({ authorId: author!.authorId });
    expect(exported.posts).toMatchObject([{ body: "Hello", attachments: [] }]);

    const issueFor = (attachments: unknown) =>
      client.discussions
        .import({
          posts: [{ ...baseLine, id: "imp_bad", attachments }] as never,
        })
        .catch((error: CalmLensError) => [
          error.code,
          (error.details as { issues?: { code: string; path: string }[] })?.issues?.[0],
        ]);

    expect(await issueFor("not-an-array")).toEqual([
      "validation/invalid-request",
      expect.objectContaining({ code: "validation/invalid-type", path: "posts.0.attachments" }),
    ]);
    expect(
      await issueFor([1, 2, 3, 4, 5].map((n) => ({ url: `https://example.com/${n}.png` }))),
    ).toEqual([
      "validation/invalid-request",
      expect.objectContaining({ code: "validation/too-big", path: "posts.0.attachments" }),
    ]);
    expect(await issueFor([{}])).toEqual([
      "validation/invalid-request",
      expect.objectContaining({
        code: "validation/invalid-type",
        path: "posts.0.attachments.0.url",
      }),
    ]);
    expect(await issueFor([{ url: "ftp://example.com/a.png" }])).toEqual([
      "validation/invalid-request",
      expect.objectContaining({
        code: "validation/invalid-format",
        path: "posts.0.attachments.0.url",
      }),
    ]);
    expect(await issueFor([{ url: "https://example.com/a.png", extra: true }])).toEqual([
      "validation/invalid-request",
      expect.objectContaining({
        code: "validation/unknown-field",
        path: "posts.0.attachments.0",
      }),
    ]);
  });
});

describe("MockCalmLensServerClient authors.update and moderate errors", () => {
  it("lazily creates unseen non-athr_ authors on update while returning 404 for missing athr_ IDs", async () => {
    const client = createClient({ createId: undefined });
    const updated = await client.authors.update({
      authorId: "external-user-99",
      status: "watched",
      reason: "New account",
    });
    expect(updated).toMatchObject({
      authorId: "external-user-99",
      status: "watched",
      revision: 2,
    });
    const events = (await client.events.list({ since: 0, types: ["author.status-changed"] })).items;
    expect(events[0]?.resource).toEqual({
      kind: "author",
      id: "external-user-99",
      sequence: 2,
    });

    await expect(
      client.authors.update({
        authorId: "athr_missing00000000000000",
        status: "watched",
      }),
    ).rejects.toMatchObject({ code: "author/not-found", status: 404 });
  });

  it("lets unexpected errors thrown by mockOptions.moderate reject directly without wrapping as sdk/transport-error", async () => {
    const boom = new Error("moderate callback failed");
    const client = new MockCalmLensServerClient({
      apiKey,
      projectId,
      maxRetries: 2,
      mockOptions: {
        moderate: () => {
          throw boom;
        },
      },
    });
    const caught = await client.text.classify({ text: "hello" }).catch((error: unknown) => error);
    expect(caught).toBe(boom);
    expect(caught).not.toBeInstanceOf(CalmLensError);
    expect(client.callsTo("text.classify")).toHaveLength(1);
  });
});

describe("MockCalmLensServerClient revisions, featured events, and asset ID validation", () => {
  it("refuses malformed asset IDs with validation/invalid-request", async () => {
    const client = createClient();
    await expect(client.assets.retrieve({ assetId: "not-a-valid-id" })).rejects.toMatchObject({
      code: PUBLIC_ERROR_CODES.VALIDATION_INVALID_REQUEST.getId(),
      status: 400,
    });
    await expect(
      client.assets.decide({ assetId: "asset_short", decision: "blocked", note: "Spam" }),
    ).rejects.toMatchObject({
      code: PUBLIC_ERROR_CODES.VALIDATION_INVALID_REQUEST.getId(),
      status: 400,
    });
  });

  it("enforces optional revision on threads.update and posts.update and emits post.featured / post.unfeatured", async () => {
    const client = createClient({ createId: undefined });
    await client.discussions.import({
      posts: [
        {
          id: "rev-post-1",
          thread: { key: "rev-thread", title: "Initial title" },
          author: { id: "rev-user-1", name: "Dana" },
          body: "First post",
          createdAt: 1_700_000_000_000,
        },
      ],
    });
    const [thread] = (await client.threads.list({ key: "rev-thread" })).items;
    const [post] = (await client.posts.list({ threadId: thread!.id })).items;
    expect(thread?.revision).toBe(1);
    expect(post?.revision).toBe(1);
    expect(post?.featured).toBe(false);

    // Unfeaturing a post that isn't featured increments revision without emitting post.unfeatured.
    const stillUnfeatured = await client.posts.update({
      postId: post!.id,
      featured: false,
      revision: 1,
    });
    expect(stillUnfeatured).toMatchObject({ featured: false, revision: 2 });
    expect((await client.events.list({ types: ["post.unfeatured"] })).items).toHaveLength(0);

    const featured = await client.posts.update({
      postId: post!.id,
      featured: true,
      revision: 2,
    });
    expect(featured).toMatchObject({ featured: true, revision: 3 });

    await expect(
      client.posts.update({ postId: post!.id, featured: false, revision: 2 }),
    ).rejects.toMatchObject({ code: PUBLIC_ERROR_CODES.POST_CHANGED.getId(), status: 409 });

    const unfeatured = await client.posts.update({
      postId: post!.id,
      featured: false,
      revision: 3,
    });
    expect(unfeatured).toMatchObject({ featured: false, revision: 4 });

    const updatedThread = await client.threads.update({
      threadId: thread!.id,
      title: "Updated title",
      revision: 1,
    });
    expect(updatedThread).toMatchObject({ title: "Updated title", revision: 2 });

    await expect(
      client.threads.update({ threadId: thread!.id, title: "Stale", revision: 1 }),
    ).rejects.toMatchObject({ code: PUBLIC_ERROR_CODES.THREAD_CHANGED.getId(), status: 409 });

    const featuredEvents = (await client.events.list({ types: ["post.featured"] })).items;
    const unfeaturedEvents = (await client.events.list({ types: ["post.unfeatured"] })).items;
    expect(featuredEvents).toHaveLength(1);
    expect(featuredEvents[0]?.type).toBe("post.featured");
    expect(featuredEvents[0]?.facts).toEqual([
      { key: "thread-namespace", value: "default" },
      { key: "thread-id", value: thread!.id },
      { key: "thread-key", value: "rev-thread" },
      { key: "post-id", value: post!.id },
      { key: "author-id", value: "rev-user-1" },
    ]);
    expect(unfeaturedEvents).toHaveLength(1);
    expect(unfeaturedEvents[0]?.type).toBe("post.unfeatured");
  });

  it("filters threads.list by keys", async () => {
    const client = createClient({ createId: undefined });
    await client.discussions.import({
      posts: [
        {
          id: "k1",
          thread: { key: "alpha" },
          author: { id: "u1", name: "Ada" },
          body: "One",
          createdAt: 1_700_000_000_000,
        },
        {
          id: "k2",
          thread: { key: "beta" },
          author: { id: "u1", name: "Ada" },
          body: "Two",
          createdAt: 1_700_000_001_000,
        },
        {
          id: "k3",
          thread: { key: "gamma" },
          author: { id: "u1", name: "Ada" },
          body: "Three",
          createdAt: 1_700_000_002_000,
        },
      ],
    });
    const matched = await client.threads.list({ keys: ["gamma", "alpha"] });
    expect(matched.items.map((thread) => thread.key).sort()).toEqual(["alpha", "gamma"]);
  });

  it("propagates a hash-list blocked child and child flags/regions/pendingReview to the parent bundle decision", async () => {
    const blockedBytes = new Uint8Array([9, 8, 7, 6]);
    const cleanBytes = new Uint8Array([1, 2, 3, 4]);
    const client = createClient({
      createId: undefined,
      completeProcessing: false,
      moderate: ({ asset }) => {
        if (asset.name === "flagged.png") {
          return mockDecision("age-restricted")
            .flag("sexual", 0.9)
            .region("DE", "blocked", "law", "sexual");
        }
        if (asset.name === "sampled.png") {
          return mockDecision("allowed").pendingReview("sampled");
        }
        if (asset.name === "uncertain.png") {
          return mockDecision("limited").pendingReview("uncertain", ["violence"]);
        }
        return "allowed";
      },
    });
    const list = await client.hashLists.create({ name: "Blocked hashes", action: "block" });
    // Upload once to get the perceptual hash the mock computes for blockedBytes, then register it.
    const seed = await client.assets.create({
      name: "seed.png",
      content: { uint8Array: blockedBytes, type: "image/png" },
    });
    await client.hashLists.addEntry({ hashListId: list.id, assetId: seed.id });

    // 1. With completeProcessing: false, completeBundle stays processing even if children settled.
    const pendingOnManualClient = await client.assets.createBundle({
      name: "Sync bundle",
      subAssets: [
        { name: "clean.png", content: { uint8Array: cleanBytes, type: "image/png" } },
        { name: "bad.png", content: { uint8Array: blockedBytes, type: "image/png" } },
      ],
    });
    expect(pendingOnManualClient.classification.status).toBe("processing");
    const settledManual = await client.completeProcessing(pendingOnManualClient.id);
    expect(settledManual.classification.status).toBe("completed");
    expect(settledManual.classification.moderation.decision).toBe("blocked");

    // 2. Async/queued children settle when completeProcessing runs on the bundle.
    const asyncClient = createClient({ createId: undefined });
    const asyncList = await asyncClient.hashLists.create({ name: "Blocked", action: "block" });
    const asyncSeed = await asyncClient.assets.classify({
      name: "seed.png",
      content: { uint8Array: blockedBytes, type: "image/png" },
    });
    await asyncClient.hashLists.addEntry({ hashListId: asyncList.id, assetId: asyncSeed.id });

    const pendingBundle = await asyncClient.assets.createBundle({
      name: "Async bundle",
      subAssets: [
        { name: "clean.png", content: { uint8Array: cleanBytes, type: "image/png" } },
        { name: "bad.png", content: { uint8Array: blockedBytes, type: "image/png" } },
      ],
    });
    expect(pendingBundle.classification.status).toBe("processing");
    const completed = await asyncClient.completeProcessing(pendingBundle.id);
    expect(completed.classification.status).toBe("completed");
    expect(completed.classification.moderation.decision).toBe("blocked");

    // 3. Regions and flagged categories propagate from a child to the bundle.
    const regionBundle = await client.assets.createBundle({
      name: "Region bundle",
      subAssets: [
        { name: "flagged.png", content: { uint8Array: cleanBytes, type: "image/png" } },
        { name: "clean.png", content: { uint8Array: cleanBytes, type: "image/png" } },
      ],
    });
    const completedRegions = await client.completeProcessing(regionBundle.id);
    expect(completedRegions.classification.moderation.decision).toBe("age-restricted");
    expect(completedRegions.classification.moderation.flaggedCategories).toEqual(["sexual"]);
    expect(completedRegions.classification.moderation.regions).toEqual([
      { region: "DE", status: "blocked", rule: "law", category: "sexual" },
    ]);

    // 4. Child pendingReview ("sampled" and "uncertain") propagates onto the bundle decision.
    const sampledBundle = await client.assets.createBundle({
      name: "Sampled bundle",
      subAssets: [
        { name: "sampled.png", content: { uint8Array: cleanBytes, type: "image/png" } },
        { name: "clean.png", content: { uint8Array: cleanBytes, type: "image/png" } },
      ],
    });
    const completedSampled = await client.completeProcessing(sampledBundle.id);
    expect(completedSampled.classification.moderation.pendingReview).toMatchObject({
      reason: "sampled",
      uncertainCategories: [],
    });

    const uncertainBundle = await client.assets.createBundle({
      name: "Uncertain bundle",
      subAssets: [
        { name: "sampled.png", content: { uint8Array: cleanBytes, type: "image/png" } },
        { name: "uncertain.png", content: { uint8Array: cleanBytes, type: "image/png" } },
      ],
    });
    const completedUncertain = await client.completeProcessing(uncertainBundle.id);
    expect(completedUncertain.classification.moderation.decision).toBe("limited");
    expect(completedUncertain.classification.moderation.pendingReview).toMatchObject({
      reason: "uncertain",
      uncertainCategories: ["violence"],
    });
  });

  it("serves plaintext-document /rendered as text/plain; charset=utf-8 and rejects transform selectors", async () => {
    const client = createClient();
    const text = "Hello plain text\nLine 2";
    const asset = await client.assets.classify({
      name: "notes.md",
      visibility: "public",
      content: { plainText: text, type: "text/markdown" },
      processingOptions: { retainContent: true },
    });

    expect(asset.type).toBe("plaintext-document");
    expect(asset.content.rendered).toBeNull();

    const rendered = await client.cdn.serve({ assetId: asset.id, resource: "rendered" });
    expect(rendered.status).toBe(200);
    expect(rendered.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(await rendered.text()).toBe(text);

    const transformed = await client.cdn.serve({
      assetId: asset.id,
      resource: "rendered",
      lens: "thumbnail",
    });
    expect(transformed.status).toBe(400);
    expect(await transformed.json()).toMatchObject({ code: "transform/invalid" });
  });
});
