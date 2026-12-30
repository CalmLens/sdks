import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  clientTarget,
  cloudinarySource,
  countMediaFolders,
  itemFromUrl,
  listSource,
  type MediaImportItem,
  type MediaImportSourceReader,
  type MediaImportTarget,
  parseCloudinaryUrl,
  parseMediaList,
  readCloudinaryCredentials,
  scopeMediaSource,
  sendMediaImport,
} from "../../src/cli/media";
import { CalmLensError } from "../../src/client/CalmLensError";
import { createMockApiKey, MockCalmLensServerClient } from "../../src/testing";

/** A target that records each public ID it's given and imports it. */
const recording = (into: string[]): MediaImportTarget => ({
  upload: async ({ publicId }) => {
    into.push(publicId);
    return "imported";
  },
});

const item = (publicId: string, fields: Partial<MediaImportItem> = {}): MediaImportItem => ({
  url: `https://res.cloudinary.com/demo/image/upload/${publicId}.jpg`,
  publicId,
  folder: null,
  name: `${publicId.split("/").pop()}.jpg`,
  tags: [],
  context: {},
  ...fields,
});

const withTempDir = async (run: (dir: string) => Promise<void>) => {
  const dir = await mkdtemp(join(tmpdir(), "calmlens-media-import-"));
  try {
    await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
};

const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

describe("Cloudinary delivery URLs", () => {
  test("reads the public ID past transformations and the version", () => {
    expect(
      parseCloudinaryUrl(
        "https://res.cloudinary.com/demo/image/upload/c_fill,w_200/e_sepia/v1700000000/products/shoes/red%20pair.jpg",
      ),
    ).toEqual({
      publicId: "products/shoes/red pair",
      format: "jpg",
      resourceType: "image",
      originalUrl:
        "https://res.cloudinary.com/demo/image/upload/v1700000000/products/shoes/red%20pair.jpg",
    });
    // Without a version, every leading transformation goes from the original's URL.
    expect(
      itemFromUrl(
        "https://res.cloudinary.com/demo/image/upload/c_fill,w_200/t_thumb/cats/tabby.png",
      ),
    ).toMatchObject({
      url: "https://res.cloudinary.com/demo/image/upload/cats/tabby.png",
      publicId: "cats/tabby",
    });
  });

  test("reads a URL without a version, a custom domain and a raw file", () => {
    expect(
      parseCloudinaryUrl("https://res.cloudinary.com/demo/video/upload/clips/intro.mp4"),
    ).toMatchObject({ publicId: "clips/intro", format: "mp4", resourceType: "video" });
    expect(parseCloudinaryUrl("https://media.example.com/image/upload/v1/logo.png")).toEqual({
      publicId: "logo",
      format: "png",
      resourceType: "image",
      originalUrl: "https://media.example.com/image/upload/v1/logo.png",
    });
    expect(
      parseCloudinaryUrl("https://res.cloudinary.com/demo/raw/upload/v2/docs/terms.pdf"),
    ).toMatchObject({ publicId: "docs/terms.pdf", format: null, resourceType: "raw" });
  });

  test("leaves other URLs alone", () => {
    expect(parseCloudinaryUrl("https://example.com/photos/cat.jpg")).toBeUndefined();
    expect(parseCloudinaryUrl("not a url")).toBeUndefined();
  });
});

describe("lists", () => {
  test("a URL list keeps each Cloudinary public ID and folder and counts lines that aren't URLs", () => {
    const { items, skipped } = parseMediaList(
      [
        "# exported 2026-12-01",
        "https://res.cloudinary.com/demo/image/upload/v1/products/shoes/red.jpg",
        "",
        "https://example.com/photos/cat.jpg?size=large",
        "ftp://example.com/old.jpg",
      ].join("\r\n"),
    );
    expect(skipped).toBe(1);
    expect(items).toEqual([
      {
        url: "https://res.cloudinary.com/demo/image/upload/v1/products/shoes/red.jpg",
        publicId: "products/shoes/red",
        folder: "products/shoes",
        name: "red.jpg",
        tags: [],
        context: {},
      },
      {
        url: "https://example.com/photos/cat.jpg?size=large",
        publicId: "photos/cat.jpg",
        folder: null,
        name: "cat.jpg",
        tags: [],
        context: {},
      },
    ]);
  });

  test("a CSV export keeps folders, tags, context and sizes", () => {
    const { items, skipped } = parseMediaList(
      [
        "public_id,format,asset_folder,secure_url,tags,context,bytes",
        'banner,png,Marketing/2026,https://res.cloudinary.com/demo/image/upload/v1/banner.png,"sale, summer",alt=Summer sale|credit=Studio,52000',
        "nested/logo,svg,,https://res.cloudinary.com/demo/image/upload/v1/nested/logo.svg,,,",
        "broken,jpg,,not-a-url,,,",
      ].join("\n"),
    );
    expect(skipped).toBe(1);
    expect(items).toEqual([
      {
        url: "https://res.cloudinary.com/demo/image/upload/v1/banner.png",
        publicId: "banner",
        folder: "Marketing/2026",
        name: "banner.png",
        tags: ["sale", "summer"],
        context: { alt: "Summer sale", credit: "Studio" },
        bytes: 52_000,
      },
      {
        url: "https://res.cloudinary.com/demo/image/upload/v1/nested/logo.svg",
        publicId: "nested/logo",
        // An empty asset_folder is the root, even when the public ID has a path.
        folder: null,
        name: "logo.svg",
        tags: [],
        context: {},
      },
    ]);
  });

  test("a CSV without a URL column names what's missing", () => {
    expect(() => parseMediaList("public_id,format\nbanner,png\n")).toThrow(/url or secure_url/);
  });
});

describe("credentials", () => {
  test("come from CLOUDINARY_URL or the three separate variables", () => {
    expect(
      readCloudinaryCredentials({ CLOUDINARY_URL: "cloudinary://123:s%2Fecret@my-cloud" }),
    ).toEqual({ cloudName: "my-cloud", apiKey: "123", apiSecret: "s/ecret" });
    expect(
      readCloudinaryCredentials({
        CLOUDINARY_CLOUD_NAME: "my-cloud",
        CLOUDINARY_API_KEY: "123",
        CLOUDINARY_API_SECRET: "secret",
      }),
    ).toEqual({ cloudName: "my-cloud", apiKey: "123", apiSecret: "secret" });
    expect(readCloudinaryCredentials({ CLOUDINARY_URL: "https://my-cloud" })).toBeUndefined();
    expect(readCloudinaryCredentials({ CLOUDINARY_CLOUD_NAME: "my-cloud" })).toBeUndefined();
  });
});

describe("Cloudinary's Admin API", () => {
  const credentials = { cloudName: "my-cloud", apiKey: "123", apiSecret: "secret" };

  /** A fake Admin API: two pages of images, one video, no raw files. */
  const adminApi = () => {
    const requests: { url: URL; authorization: string | null }[] = [];
    const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      requests.push({ url, authorization: new Headers(init?.headers).get("authorization") });
      const type = url.pathname.split("/")[4];
      const cursor = url.searchParams.get("next_cursor");
      if (type === "image" && !cursor) {
        return Response.json({
          resources: [
            {
              public_id: "products/red",
              format: "jpg",
              secure_url: "https://res.cloudinary.com/my-cloud/image/upload/v1/products/red.jpg",
              bytes: 1200,
              asset_folder: "Shop",
              tags: ["shoes"],
              context: { custom: { alt: "Red shoes", rank: 3 } },
            },
          ],
          next_cursor: "page-2",
        });
      }
      if (type === "image") {
        return Response.json({
          resources: [
            {
              public_id: "logo",
              format: "png",
              secure_url: "https://res.cloudinary.com/my-cloud/image/upload/v1/logo.png",
            },
          ],
        });
      }
      if (type === "video") {
        return Response.json({
          resources: [
            {
              public_id: "clips/intro",
              format: "mp4",
              secure_url: "https://res.cloudinary.com/my-cloud/video/upload/v1/clips/intro.mp4",
              bytes: 40_000_000,
            },
          ],
        });
      }
      return Response.json({ resources: [] });
    }) as typeof fetch;
    return { requests, fetch };
  };

  const collect = async (source: MediaImportSourceReader, cursor: string | null = null) => {
    const pages = [];
    for await (const page of source.pages(cursor)) pages.push(page);
    return pages;
  };

  test("lists every resource type oldest first, with tags, context and folders", async () => {
    const { requests, fetch } = adminApi();
    const source = cloudinarySource({ credentials, batchSize: 100, fetch });
    const pages = await collect(source);

    expect(source.key).toBe("cloudinary:my-cloud");
    expect(pages.map((page) => page.cursor)).toEqual(["image:", "image:page-2", "video:", "raw:"]);
    expect(pages.flatMap((page) => page.items)).toEqual([
      {
        url: "https://res.cloudinary.com/my-cloud/image/upload/v1/products/red.jpg",
        publicId: "products/red",
        folder: "Shop",
        name: "red.jpg",
        tags: ["shoes"],
        context: { alt: "Red shoes", rank: "3" },
        bytes: 1200,
      },
      expect.objectContaining({ publicId: "logo", folder: null, name: "logo.png" }),
      expect.objectContaining({
        publicId: "clips/intro",
        folder: "clips",
        name: "intro.mp4",
        bytes: 40_000_000,
      }),
    ]);
    expect(requests[0]?.url.pathname).toBe("/v1_1/my-cloud/resources/image/upload");
    expect(Object.fromEntries(requests[0]?.url.searchParams ?? [])).toEqual({
      max_results: "100",
      direction: "asc",
      tags: "true",
      context: "true",
    });
    expect(
      requests.every((request) => request.authorization === `Basic ${btoa("123:secret")}`),
    ).toBe(true);
    // The secret never goes in a URL.
    expect(requests.some((request) => request.url.href.includes("secret"))).toBe(false);
  });

  test("a saved cursor lists again from that page", async () => {
    const { requests, fetch } = adminApi();
    const pages = await collect(
      cloudinarySource({ credentials, batchSize: 100, fetch }),
      "image:page-2",
    );
    expect(pages.map((page) => page.cursor)).toEqual(["image:page-2", "video:", "raw:"]);
    expect(requests[0]?.url.searchParams.get("next_cursor")).toBe("page-2");
  });

  test("an error answer stops the listing with Cloudinary's message", async () => {
    const fetch = (async () =>
      Response.json(
        { error: { message: "Invalid credentials" } },
        { status: 401 },
      )) as unknown as typeof globalThis.fetch;
    await expect(collect(cloudinarySource({ credentials, batchSize: 100, fetch }))).rejects.toThrow(
      "Cloudinary answered 401: Invalid credentials",
    );
  });
});

describe("sending", () => {
  test("uploads every item in batches, counts outcomes and removes the progress file", async () => {
    await withTempDir(async (dir) => {
      const statePath = join(dir, "list.txt.calmlens-media-import.json");
      const uploaded: string[] = [];
      const batches: number[] = [];
      const result = await sendMediaImport({
        source: listSource(
          "cloudinary",
          ["a", "b", "c", "d", "e"].map((id) => item(id)),
          2,
        ),
        target: {
          upload: async ({ publicId }) => {
            if (publicId === "c") throw new Error("unreachable");
            uploaded.push(publicId);
            return publicId === "b" ? "skipped" : "imported";
          },
        },
        statePath,
        concurrency: 2,
        onBatch: ({ sent }) => batches.push(sent),
      });
      expect(uploaded.sort()).toEqual(["a", "b", "d", "e"]);
      expect(result).toEqual({
        imported: 3,
        skipped: 1,
        failed: [{ publicId: "c", code: "failed", message: "unreachable" }],
        resumed: false,
      });
      expect(batches).toEqual([2, 4, 5]);

      // The failure is kept: the next run sends only it again, and reports every run's totals.
      const retried: string[] = [];
      const again = await sendMediaImport({
        source: listSource(
          "cloudinary",
          ["a", "b", "c", "d", "e"].map((id) => item(id)),
          2,
        ),
        target: recording(retried),
        statePath,
      });
      expect(retried).toEqual(["c"]);
      expect(again).toEqual({ imported: 4, skipped: 1, failed: [], resumed: true });
      expect(await exists(statePath)).toBe(false);
    });
  });

  test("an invalid key or missing permission stops the import without saving the page as done", async () => {
    await withTempDir(async (dir) => {
      const statePath = join(dir, "progress.json");
      const items = ["a", "b", "c", "d"].map((id) => item(id));
      let refusing = true;
      const sent: string[] = [];
      const target: MediaImportTarget = {
        upload: async ({ publicId }) => {
          if (refusing && publicId === "c")
            throw new CalmLensError("api-key/invalid", { status: 401 });
          sent.push(publicId);
          return "imported";
        },
      };
      await expect(
        sendMediaImport({ source: listSource("x", items, 2), target, statePath, concurrency: 1 }),
      ).rejects.toMatchObject({ code: "api-key/invalid" });
      expect(sent).toEqual(["a", "b"]);
      // The first page is saved as done; the second, which it stopped on, isn't.
      expect(JSON.parse(await readFile(statePath, "utf8"))).toMatchObject({
        cursor: "0",
        done: 2,
        failed: [],
      });

      refusing = false;
      const result = await sendMediaImport({
        source: listSource("x", items, 2),
        target,
        statePath,
      });
      expect(sent).toEqual(["a", "b", "c", "d"]);
      expect(result).toEqual({ imported: 4, skipped: 0, failed: [], resumed: true });
    });
  });

  test("an interrupted import resumes at the batch it stopped on", async () => {
    await withTempDir(async (dir) => {
      const statePath = join(dir, "progress.json");
      const items = ["a", "b", "c", "d", "e", "f"].map((id) => item(id));
      // The first run's source fails while listing its third page.
      const failing: MediaImportSourceReader = {
        key: "fixture",
        pages: async function* (cursor) {
          for await (const page of listSource("x", items, 2).pages(cursor)) {
            if (page.cursor === "4") throw new Error("connection reset");
            yield page;
          }
        },
      };
      const firstRun: string[] = [];
      await expect(
        sendMediaImport({
          source: failing,
          target: recording(firstRun),
          statePath,
        }),
      ).rejects.toThrow("connection reset");
      expect(firstRun).toEqual(["a", "b", "c", "d"]);
      expect(JSON.parse(await readFile(statePath, "utf8"))).toMatchObject({
        source: "fixture",
        cursor: "2",
        done: 2,
      });

      const secondRun: string[] = [];
      const result = await sendMediaImport({
        source: { key: "fixture", pages: listSource("x", items, 2).pages },
        target: recording(secondRun),
        statePath,
      });
      // The saved page was complete, so only the pages after it are sent.
      expect(secondRun).toEqual(["e", "f"]);
      expect(result.resumed).toBe(true);
      expect(await exists(statePath)).toBe(false);
    });
  });

  test("progress from another source is ignored", async () => {
    await withTempDir(async (dir) => {
      const statePath = join(dir, "progress.json");
      await Bun.write(
        statePath,
        JSON.stringify({ source: "cloudinary:other", cursor: "2", done: 2, totals: {} }),
      );
      const sent: string[] = [];
      await sendMediaImport({
        source: listSource(
          "cloudinary",
          ["a", "b", "c"].map((id) => item(id)),
          2,
        ),
        target: recording(sent),
        statePath,
      });
      expect(sent).toEqual(["a", "b", "c"]);
    });
  });
});

describe("the CalmLens side", () => {
  const client = () => new MockCalmLensServerClient({ apiKey: createMockApiKey() });

  test("uploads by URL into nested folders made once, with the public ID, tags and context", async () => {
    const calmlens = client();
    const existing = await calmlens.folders.create({ name: "products" });
    const target = clientTarget(calmlens);
    const first = await target.upload(
      item("products/shoes/red", {
        folder: "products/shoes",
        tags: ["shoes", "sale"],
        context: { alt: "Red shoes" },
      }),
    );
    const second = await target.upload(item("products/shoes/blue", { folder: "products/shoes" }));
    expect([first, second]).toEqual(["imported", "imported"]);

    const children = await calmlens.folders.list({ parentId: existing.id });
    expect(children.items.map((folder) => folder.name)).toEqual(["shoes"]);
    const shoes = children.items[0]!;
    const assets = await calmlens.assets.list({ filter: `folderId==${shoes.id}` });
    const red = assets.items.find((asset) => asset.externalId === "products/shoes/red");
    expect(assets.items.map((asset) => asset.externalId).sort()).toEqual([
      "products/shoes/blue",
      "products/shoes/red",
    ]);
    expect(red?.name).toBe("red.jpg");
    expect(red?.tags).toEqual(["shoes", "sale"]);
    expect(red?.metadata).toEqual({ alt: "Red shoes" });
    expect(red?.externalUrl).toBe(
      "https://res.cloudinary.com/demo/image/upload/products/shoes/red.jpg",
    );
  });

  test("an asset the project already has is skipped", async () => {
    const calmlens = client();
    const target = clientTarget(calmlens);
    expect(await target.upload(item("banner"))).toBe("imported");
    expect(await target.upload(item("banner"))).toBe("skipped");
    const assets = await calmlens.assets.list({});
    expect(assets.items.filter((asset) => asset.externalId === "banner")).toHaveLength(1);
  });

  test("an original over the remote URL limit is downloaded and sent as content", async () => {
    const calmlens = client();
    const fetched: string[] = [];
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const target = clientTarget(calmlens, {
      fetch: (async (input: RequestInfo | URL) => {
        fetched.push(String(input));
        const response = new Response(bytes, { headers: { "content-type": "video/mp4" } });
        const refuse = async (): Promise<never> => {
          throw new Error("Expected streaming download");
        };
        response.blob = refuse;
        response.arrayBuffer = refuse;
        return response;
      }) as typeof fetch,
    });
    const video = item("clips/intro", {
      url: "https://res.cloudinary.com/demo/video/upload/clips/intro.mp4",
      name: "intro.mp4",
      bytes: 40_000_000,
    });
    expect(await target.upload(video)).toBe("imported");
    expect(fetched).toEqual([video.url]);
    const [asset] = (await calmlens.assets.list({})).items;
    expect(asset?.externalId).toBe("clips/intro");
    // Sent as content, not as a URL CalmLens fetched.
    expect(asset?.externalUrl).toBeNull();
  });

  test("cleans up newly created empty folders when remote-URL imports fail, keeping existing and populated ones", async () => {
    const calmlens = client();
    const existing = await calmlens.folders.create({ name: "existing" });
    const target = clientTarget(calmlens);

    // Fail all uploads under "orphan/nested" and "existing/failed-child" while succeeding in "shared/ok".
    calmlens.failNextRequest("upload/unsupported-type", { operation: "assets.create" });
    await expect(
      target.upload(item("orphan/nested/bad", { folder: "orphan/nested" })),
    ).rejects.toMatchObject({ code: "upload/unsupported-type" });

    calmlens.failNextRequest("upload/unsupported-type", { operation: "assets.create" });
    await expect(
      target.upload(item("existing/failed-child/bad", { folder: "existing/failed-child" })),
    ).rejects.toMatchObject({ code: "upload/unsupported-type" });

    // Concurrently fail one folder and succeed in another under the same new parent "shared".
    await withTempDir(async (dir) => {
      const statePath = join(dir, "state.json");
      const items = [
        item("shared/failing/bad", { folder: "shared/failing" }),
        item("shared/ok/good", { folder: "shared/ok" }),
      ];
      calmlens.failNextRequest("upload/unsupported-type", { operation: "assets.create" });
      const result = await sendMediaImport({
        source: listSource("cloudinary", items, 10),
        target,
        statePath,
        concurrency: 2,
      });
      expect(result.imported).toBe(1);
      expect(result.failed).toHaveLength(1);
    });

    const topFolders = (await calmlens.folders.list({})).items;
    expect(topFolders.map((f) => f.name).sort()).toEqual(["existing", "shared"]);
    const existingChildren = (await calmlens.folders.list({ parentId: existing.id })).items;
    expect(existingChildren).toEqual([]);
    const shared = topFolders.find((f) => f.name === "shared")!;
    const sharedChildren = (await calmlens.folders.list({ parentId: shared.id })).items;
    expect(sharedChildren.map((f) => f.name)).toEqual(["ok"]);
  });

  test("listSource fingerprint invalidates stale failed URLs when rows are edited in place and scopeMediaSource isolates targets", async () => {
    await withTempDir(async (dir) => {
      const statePath = join(dir, "list.csv.calmlens-media-import.json");
      const firstItems = [
        item("a", { url: "https://example.com/a.jpg" }),
        item("b", { url: "https://example.com/broken-b.jpg" }),
      ];
      const firstRun = await sendMediaImport({
        source: scopeMediaSource(listSource("cloudinary", firstItems, 10), {
          projectId: "proj_1",
          folderId: null,
          visibility: "public",
        }),
        target: {
          upload: async (entry) => {
            if (entry.url.includes("broken")) throw new Error("404");
            return "imported";
          },
        },
        statePath,
      });
      expect(firstRun.failed).toHaveLength(1);
      expect(await exists(statePath)).toBe(true);

      // Editing row 2's URL in place (same row count and first publicId) produces a new source key,
      // so the stale broken URL in the progress file is invalidated and the fixed URL is sent.
      const editedItems = [
        item("a", { url: "https://example.com/a.jpg" }),
        item("b", { url: "https://example.com/fixed-b.jpg" }),
      ];
      const sentUrls: string[] = [];
      const secondRun = await sendMediaImport({
        source: scopeMediaSource(listSource("cloudinary", editedItems, 10), {
          projectId: "proj_1",
          folderId: null,
          visibility: "public",
        }),
        target: {
          upload: async (entry) => {
            sentUrls.push(entry.url);
            return entry.publicId === "a" ? "skipped" : "imported";
          },
        },
        statePath,
      });
      expect(sentUrls).toEqual(["https://example.com/a.jpg", "https://example.com/fixed-b.jpg"]);
      expect(secondRun).toEqual({ imported: 1, skipped: 1, failed: [], resumed: false });
      expect(await exists(statePath)).toBe(false);
    });
  });

  test("clientTarget forwards visibility and countMediaFolders counts distinct nested folders", async () => {
    const calmlens = client();
    const target = clientTarget(calmlens, { visibility: "private" });
    await target.upload(item("albums/2026/photo", { folder: "albums/2026" }));
    const assets = await calmlens.assets.list({});
    expect(assets.items[0]?.visibility).toBe("private");

    expect(
      countMediaFolders([
        item("a", { folder: "albums/2026" }),
        item("b", { folder: "albums/2025" }),
        item("c", { folder: null }),
      ]),
    ).toBe(3);
  });
});
