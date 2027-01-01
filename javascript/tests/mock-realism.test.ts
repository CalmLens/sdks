import { describe, expect, it } from "bun:test";
import { MIN_MULTIPART_UPLOAD_PART_BYTES } from "../src/contract/SharedConstants.js";
import {
  assetSort,
  type CalmLensError,
  CalmLensServerClient,
  AssetFilter as f,
} from "../src/server";
import {
  createMockApiKey,
  InMemoryMockDatabaseStorage,
  InMemoryMockImageStorage,
  MOCK_API_KEY_ID,
  MockCalmLensServerClient,
  mockDecision,
  toWebhookEventPayload,
} from "../src/testing";

const projectId = "proj_8fK2mQx7Lp4NvB3tRz9Y";

const createClient = (
  mockOptions: ConstructorParameters<typeof MockCalmLensServerClient>[0]["mockOptions"] = {},
) => {
  let id = 0;
  let clock = 1_700_000_000_000;
  return new MockCalmLensServerClient({
    apiKey: createMockApiKey(),
    projectId,
    mockOptions: {
      createId: (prefix) => `${prefix}_${String(++id).padStart(20, "0")}`,
      now: () => clock++,
      ...mockOptions,
    },
  });
};

const text = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  content: { plainText: name, type: "text/plain" },
  ...extra,
});

const caught = (promise: Promise<unknown>) =>
  promise.then(
    () => undefined,
    (error: CalmLensError) => error,
  );

describe("MockCalmLensServerClient errors", () => {
  it("carry the API's HTTP status, a request ID and response headers", async () => {
    const client = createClient();
    const error = (await caught(
      client.assets.retrieve({ assetId: "asset_00000000000000000000" }),
    ))!;
    expect(error).toMatchObject({ code: "asset/not-found", status: 404 });
    expect(error.requestId).toMatch(/^mock-request-\d+$/);
    expect(error.headers?.get("x-request-id")).toBe(error.requestId!);
    expect(error.isNotFound()).toBe(true);

    await client.folders.create({ name: "Docs" });
    expect(await caught(client.folders.create({ name: "Docs" }))).toMatchObject({
      code: "folder/duplicate-name",
      status: 409,
    });
    // The error names the asset that holds the external ID, on upload and on update.
    const holder = await client.assets.create(text("a", { externalId: "post-1" }));
    expect(await caught(client.assets.create(text("b", { externalId: "post-1" })))).toMatchObject({
      code: "asset/duplicate-external-id",
      status: 409,
      details: { assetId: holder.id },
    });
    const other = await client.assets.create(text("c"));
    expect(
      await caught(client.assets.update({ assetId: other.id, externalId: "post-1" })),
    ).toMatchObject({ code: "asset/duplicate-external-id", details: { assetId: holder.id } });
  });
});

describe("MockCalmLensServerClient listing", () => {
  it("applies the sort and RSQL filters", async () => {
    const client = createClient();
    await client.assets.classify(text("b-allowed"));
    await client.assets.create(text("a-pending"));
    await client.assets.classify(text("c-allowed"));

    const newestFirst = await client.assets.list();
    expect(newestFirst.items.map((asset) => asset.name)).toEqual([
      "c-allowed",
      "a-pending",
      "b-allowed",
    ]);

    const allowedByName = await client.assets.list({
      filter: f.decision.eq("allowed"),
      sort: assetSort("createdAt"),
    });
    expect(allowedByName.items.map((asset) => asset.name)).toEqual(["b-allowed", "c-allowed"]);
    expect(allowedByName.hasMore).toBe(false);

    const either = await client.assets.list({
      filter: f.or(f.name.eq("a-pending"), f.name.eq("c-allowed")),
    });
    expect(either.items.map((asset) => asset.name).sort()).toEqual(["a-pending", "c-allowed"]);
    const both = await client.assets.list({
      filter: f.and(f.decision.eq("allowed"), f.name.ne("b-allowed")),
    });
    expect(both.items.map((asset) => asset.name)).toEqual(["c-allowed"]);
  });

  it("iterates every page", async () => {
    const client = createClient();
    for (const name of ["a", "b", "c"]) await client.assets.create(text(name));
    const names: string[] = [];
    for await (const asset of client.assets.list({
      pageSize: 2,
      sort: "createdAt",
    })) {
      names.push(asset.name);
    }
    expect(names).toEqual(["a", "b", "c"]);
    expect(client.callsTo("assets.list")).toHaveLength(2);
  });

  it("sorts and filters by registered metadata.<fieldId> with NULLS LAST and RSQL operators", async () => {
    const client = createClient();
    await client.metadataFields.ensure({
      fields: [
        { id: "priority", title: "Priority", type: "number", icon: "hash", color: "#2563eb" },
        { id: "cms-status", title: "Status", type: "string", icon: "tag", color: "#2563eb" },
        { id: "featured", title: "Featured", type: "boolean", icon: "layers", color: "#2563eb" },
        {
          id: "publishedAt",
          title: "Published",
          type: "date",
          icon: "link",
          color: "#2563eb",
        },
      ],
    });
    await client.assets.create({
      ...text("p2"),
      metadata: {
        priority: 2,
        "cms-status": "Draft",
        featured: false,
        publishedAt: "2026-01-02T00:00:00Z",
      },
    });
    await client.assets.create({
      ...text("p10"),
      metadata: {
        priority: 10,
        "cms-status": "Published",
        featured: true,
        publishedAt: "2026-01-10T00:00:00Z",
      },
    });
    await client.assets.create({
      ...text("p5"),
      metadata: {
        priority: 5,
        "cms-status": "Archived",
        featured: true,
        publishedAt: "2026-01-05T00:00:00Z",
      },
    });
    await client.assets.create({
      ...text("missing"),
      metadata: { "cms-status": "draft-notes" },
    });

    // Descending numeric sort puts 10 > 5 > 2 (not string order) and keeps missing/null last.
    const descPageNames: string[] = [];
    for await (const asset of client.assets.list({ sort: "-metadata.priority", pageSize: 2 })) {
      descPageNames.push(asset.name);
    }
    expect(descPageNames).toEqual(["p10", "p5", "p2", "missing"]);

    // Ascending sort also keeps missing/null last (NULLS LAST).
    const asc = await client.assets.list({ sort: "metadata.priority" });
    expect(asc.items.map((asset) => asset.name)).toEqual(["p2", "p5", "p10", "missing"]);

    // Date and boolean sorting also keep missing values last.
    const byDateDesc = await client.assets.list({ sort: "-metadata.publishedAt" });
    expect(byDateDesc.items.map((asset) => asset.name)).toEqual(["p10", "p5", "p2", "missing"]);
    const byBoolDesc = await client.assets.list({ sort: "-metadata.featured,-id" });
    expect(byBoolDesc.items.slice(0, 2).every((a) => a.name === "p10" || a.name === "p5")).toBe(
      true,
    );
    expect(byBoolDesc.items.map((asset) => asset.name).slice(2)).toEqual(["p2", "missing"]);

    // RSQL operators: =ge=, =gt=, =lt=, =le=, ==, !=, =in=, =out=, wildcards, and null.
    const ge5 = await client.assets.list({
      filter: "metadata.priority=ge=5",
      sort: "-metadata.priority",
    });
    expect(ge5.items.map((asset) => asset.name)).toEqual(["p10", "p5"]);

    const range = await client.assets.list({
      filter: "metadata.priority=gt=2;metadata.priority=lt=10",
    });
    expect(range.items.map((asset) => asset.name)).toEqual(["p5"]);

    const le5 = await client.assets.list({
      filter: "metadata.priority=le=5",
      sort: "metadata.priority",
    });
    expect(le5.items.map((asset) => asset.name)).toEqual(["p2", "p5"]);

    const wild = await client.assets.list({
      filter: "metadata.cms-status==draft*",
      sort: "createdAt",
    });
    expect(wild.items.map((asset) => asset.name)).toEqual(["p2", "missing"]);

    const featured = await client.assets.list({
      filter: "metadata.featured==true;metadata.cms-status=in=(Published,Archived)",
      sort: "-metadata.priority",
    });
    expect(featured.items.map((asset) => asset.name)).toEqual(["p10", "p5"]);

    const notPublished = await client.assets.list({
      filter: "metadata.cms-status=out=(Published,Archived)",
      sort: "createdAt",
    });
    expect(notPublished.items.map((asset) => asset.name)).toEqual(["p2", "missing"]);

    const missingPriority = await client.assets.list({ filter: f.metadata("priority").eq(null) });
    expect(missingPriority.items.map((asset) => asset.name)).toEqual(["missing"]);

    const presentPriority = await client.assets.list({
      filter: "metadata.priority!=null",
      sort: "metadata.priority",
    });
    expect(presentPriority.items.map((asset) => asset.name)).toEqual(["p2", "p5", "p10"]);

    // Rejects unregistered or invalid metadata fields in sort and filter.
    expect(await caught(client.assets.list({ sort: "metadata.unknown" }))).toMatchObject({
      code: "ordering/unsupported-field",
    });
    expect(await caught(client.assets.list({ sort: "metadata.1bad" }))).toMatchObject({
      code: "validation/invalid-request",
      details: {
        issues: [expect.objectContaining({ path: "sort", code: "validation/invalid-value" })],
      },
    });
    expect(await caught(client.assets.list({ filter: "metadata.unknown==x" }))).toMatchObject({
      code: "filter/invalid",
    });
    expect(
      await caught(client.assets.list({ filter: "metadata.priority=ge=notanumber" })),
    ).toMatchObject({ code: "filter/invalid" });
    expect(
      await caught(client.assets.list({ filter: "metadata.featured=gt=false" })),
    ).toMatchObject({
      code: "filter/invalid",
    });
  });

  it("searches names, IDs and external IDs, best match first", async () => {
    const client = createClient();
    await client.assets.create(text("red car at night"));
    const exact = await client.assets.create(text("red car"));
    await client.assets.create(text("blue boat"));
    const result = await client.assets.search({ query: "Red Car" });
    expect(result.items.map((item) => item.asset.id)[0]).toBe(exact.id);
    expect(result.items).toHaveLength(2);
    expect(result.items[0]!.matchedFields).toContain("name");
    expect(client.callsTo("assets.search")).toHaveLength(1);
  });
});

describe("MockCalmLensServerClient events", () => {
  it("returns enqueued events after a cursor, in pages, like the API", async () => {
    const client = createClient();
    const { nextCursor: start } = await client.events.list();
    const first = await client.enqueueEvent({ type: "asset.uploaded" });
    const second = await client.enqueueEvent({ type: "asset.allowed", assetId: "asset-1" });

    const page = await client.events.list({ cursor: start, pageSize: 1 });
    expect(page.items.map((event) => event.id)).toEqual([first.id]);
    expect(page.hasMore).toBe(true);
    const rest = await client.events.list({ cursor: page.nextCursor });
    expect(rest.items.map((event) => event.id)).toEqual([second.id]);
    expect(rest.hasMore).toBe(false);

    const seen: string[] = [];
    for await (const event of client.events.list({ cursor: start, pageSize: 1 })) {
      seen.push(event.id);
    }
    expect(seen).toEqual([first.id, second.id]);
    // A webhook delivers the event in the shape events.list returns it.
    expect(toWebhookEventPayload(rest.items[0]!)).toEqual(rest.items[0]!);
    expect(rest.items[0]).toMatchObject({
      resource: { kind: "asset", id: "asset-1", sequence: 1 },
      description: null,
    });
    // Like the API's events, it carries no copy of its asset.
    expect(rest.items[0]).not.toHaveProperty("asset");

    expect(await caught(client.events.list({ cursor: "bogus" }))).toMatchObject({
      code: "cursor/invalid",
      status: 400,
    });
  });
});

describe("MockCalmLensServerClient assets.decide", () => {
  it("puts the reviewer's applied decision in force, and leaves it when one confirms the decision", async () => {
    const client = new MockCalmLensServerClient({
      apiKey: createMockApiKey(),
      projectId,
      mockOptions: {
        moderate: () => mockDecision("blocked").flag("spam", 0.9).pendingReview("sampled"),
      },
    });
    const asset = await client.assets.classify(text("post"));
    const automated = {
      decidedBy: "automated",
      flaggedCategories: ["spam"],
      automated: expect.objectContaining({ decision: "blocked", flaggedCategories: ["spam"] }),
      review: null,
    };
    expect(asset.classification.moderation).toMatchObject(automated);

    // Confirming the decision a queued review waits on records it without applying it.
    const confirmed = await client.assets.decide({
      assetId: asset.id,
      decision: "blocked",
      note: "Still spam",
      categories: ["spam", "profanity"],
    });
    expect(confirmed.classification.moderation).toMatchObject(automated);

    const allowed = await client.decide(asset.id, "allowed");
    expect(allowed.classification.moderation).toMatchObject({
      decision: "allowed",
      decidedBy: "reviewer",
      flaggedCategories: [],
      automated: expect.objectContaining({ decision: "blocked", flaggedCategories: ["spam"] }),
      review: { decision: "allowed", categories: [], note: null, appealId: null },
    });
  });

  it("records the API key and note, and refuses decisions the API refuses", async () => {
    const client = createClient();
    const asset = await client.assets.classify(text("post"));
    const { nextCursor } = await client.events.list();

    const blocked = await client.assets.decide({
      assetId: asset.id,
      decision: "blocked",
      note: "  Spam  ",
    });
    // The decision follows the automated one in the history, naming the API key that decided,
    // never a person's name or email.
    expect(blocked.classification.moderation.history).toEqual([
      expect.objectContaining({ type: "moderated", decision: "allowed" }),
      {
        type: "decided",
        at: expect.any(Number),
        actor: { type: "api-key", id: MOCK_API_KEY_ID, name: null },
        decision: "blocked",
        previousDecision: "allowed",
        applied: true,
        note: "Spam",
        categories: [],
        reviewId: null,
        appealId: null,
      },
    ]);
    const [event] = (await client.events.list({ cursor: nextCursor })).items;
    expect(event?.actor).toEqual({ type: "api-key", id: MOCK_API_KEY_ID });
    expect(event?.facts).toEqual(
      expect.arrayContaining([
        { key: "reviewer-name", value: "An API key" },
        { key: "note", value: "Spam" },
      ]),
    );

    expect(
      await caught(client.assets.decide({ assetId: asset.id, decision: "allowed", note: " " })),
    ).toMatchObject({
      code: "validation/invalid-request",
      status: 400,
      details: { issues: [{ path: "note", code: "validation/too-small" }] },
    });
    expect(
      await caught(
        client.assets.decide({ assetId: asset.id, decision: "purged", note: "Illegal" } as never),
      ),
    ).toMatchObject({
      code: "validation/invalid-request",
      details: { issues: [{ path: "confirmPurge", code: "validation/invalid-value" }] },
    });

    await client.assets.decide({
      assetId: asset.id,
      decision: "purged",
      note: "Illegal",
      confirmPurge: true,
    });
    expect(
      await caught(client.assets.decide({ assetId: asset.id, decision: "allowed", note: "Fine" })),
    ).toMatchObject({ code: "asset/content-purged", status: 409 });
    expect(
      (await client.assets.decide({ assetId: asset.id, decision: "blocked", note: "Keep blocked" }))
        .classification.moderation.decision,
    ).toBe("blocked");

    const uploading = await client.assets.create({
      name: "doc.pdf",
      part: {
        uint8Array: new Uint8Array(MIN_MULTIPART_UPLOAD_PART_BYTES).fill(1),
        type: "application/pdf",
        isFinal: false,
      },
    });
    expect(
      await caught(client.assets.decide({ assetId: uploading.id, decision: "blocked", note: "x" })),
    ).toMatchObject({ code: "asset/processing", status: 409 });
    const queued = await client.assets.create(text("queued"));
    expect(queued.classification.status).toBe("processing");
    expect(
      await caught(client.assets.decide({ assetId: queued.id, decision: "blocked", note: "x" })),
    ).toMatchObject({ code: "asset/processing", status: 409 });
  });
});

describe("MockCalmLensServerClient multipart and idempotency", () => {
  const firstPart = new Uint8Array(MIN_MULTIPART_UPLOAD_PART_BYTES).fill(1);

  it("rejects mismatched declared sizes without creating or completing an upload", async () => {
    const client = createClient();
    await expect(
      client.assets.create({
        name: "bad.txt",
        part: { base64: "aGVsbG8=", type: "text/plain", isFinal: true, sizeInBytes: 6 },
      }),
    ).rejects.toMatchObject({ code: "upload-payload/invalid" });
    expect((await client.assets.list()).items).toEqual([]);
    const uploading = await client.assets.create({
      name: "doc.pdf",
      part: { uint8Array: firstPart, type: "application/pdf", isFinal: false },
    });
    await expect(
      client.assets.uploadPart({
        assetId: uploading.id,
        part: { base64: "aGVsbG8=", partNumber: 2, isFinal: true, sizeInBytes: 6 },
      }),
    ).rejects.toMatchObject({ code: "upload-payload/invalid" });
    const unchanged = await client.assets.retrieve({ assetId: uploading.id });
    expect(unchanged.upload).toMatchObject({ status: "uploading", partsReceived: 1 });
  });

  it("applies the queue mode saved at the start and enforces part order", async () => {
    const client = createClient();
    const started = await client.assets.classify({
      name: "photo.png",
      part: { uint8Array: firstPart, type: "image/png" },
    });
    expect(started.upload.status).toBe("uploading");
    expect(
      await caught(
        client.assets.uploadPart({
          assetId: started.id,
          part: { uint8Array: [1], partNumber: 3, isFinal: true },
        }),
      ),
    ).toMatchObject({ code: "upload-part/invalid-number", details: { expectedPartNumber: 2 } });

    const finished = await client.assets.uploadPart({
      assetId: started.id,
      part: { uint8Array: [1], partNumber: 2, isFinal: true },
    });
    // Started with classify, so the saved choice is to wait for the decision.
    expect(finished.classification.status).toBe("completed");
    expect(finished.classification.moderation.decision).toBe("allowed");
    expect(
      await caught(
        client.assets.uploadPart({
          assetId: started.id,
          part: { uint8Array: [1], partNumber: 3, isFinal: true },
        }),
      ),
    ).toMatchObject({ code: "upload/not-open", status: 409 });
  });
});

describe("MockCalmLensServerClient idempotency keys on every write", () => {
  it("runs a keyed folders.create once when it is retried after its response was lost", async () => {
    const apiKey = createMockApiKey();
    const mock = new MockCalmLensServerClient({ apiKey, projectId });
    let lost = 0;
    // A real client whose first response is lost after the mock ran the request.
    const client = new CalmLensServerClient({
      apiKey,
      projectId,
      baseUrl: mock.toJSON().baseUrl,
      maxRetries: 1,
      fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
        const response = await mock.fetchCdn(String(input), init);
        if (lost++ === 0) throw new TypeError("fetch failed: connection reset");
        return response;
      }) as typeof fetch,
    });
    const folder = await client.folders.create({ name: "Uploads" }, { idempotencyKey: "folder-1" });
    expect(mock.callsTo("folders.create")).toHaveLength(2);
    expect(folder.lastResponse.headers.get("idempotent-replayed")).toBe("true");
    expect((await mock.folders.list()).items.map(({ id }) => id)).toEqual([folder.id]);
  });

  it("replays a keyed delete instead of running it again", async () => {
    const client = createClient();
    const folder = await client.folders.create({ name: "Old" });
    await client.folders.delete({ folderId: folder.id }, { idempotencyKey: "delete-1" });
    await client.folders.delete({ folderId: folder.id }, { idempotencyKey: "delete-1" });
    expect(client.callsTo("folders.delete").map(({ status }) => status)).toEqual([200, 200]);
    expect(
      await caught(client.folders.delete({ folderId: folder.id }, { idempotencyKey: "delete-2" })),
    ).toMatchObject({ code: "folder/not-found", status: 404 });
  });

  it("gives each request of a split lenses.ensure its own key", async () => {
    const client = createClient();
    const lenses = Array.from({ length: 101 }, (_, i) => ({
      identifier: `lens-${i}`,
      name: `Lens ${i}`,
      type: "image" as const,
      transform: { width: 100 + i },
    }));
    const ensured = await client.lenses.ensure({ lenses }, { idempotencyKey: "lenses-1" });
    expect(ensured.map(({ identifier }) => identifier)).toEqual(lenses.map((l) => l.identifier));
    expect(
      client.callsTo("lenses.ensure").map(({ headers }) => headers["idempotency-key"]),
    ).toEqual(["lenses-1:chunk-1", "lenses-1:chunk-2"]);
  });

  it("refuses a key reused for a different write", async () => {
    const client = createClient();
    await client.folders.create({ name: "Uploads" }, { idempotencyKey: "folder-1" });
    expect(
      await caught(client.folders.create({ name: "Archive" }, { idempotencyKey: "folder-1" })),
    ).toMatchObject({ code: "idempotency/key-reused", status: 409 });
    expect((await client.folders.list()).items.map(({ name }) => name)).toEqual(["Uploads"]);
  });
});

describe("MockCalmLensServerClient CDN", () => {
  it("serves JSON errors and content headers like the CDN", async () => {
    const client = createClient();
    const missing = await client.cdn.serve({ assetId: "missing" });
    expect(missing.status).toBe(404);
    expect(missing.headers.get("content-type")).toBe("application/json");
    expect(await missing.json()).toMatchObject({ code: "asset/not-found" });

    const uploaded = await client.assets.classify({
      name: "a.pdf",
      visibility: "public",
      content: { uint8Array: [1, 2, 3], type: "application/pdf" },
    });
    // Documents are moderated in the background; once allowed, the CDN delivers them.
    const asset = await client.completeProcessing(uploaded.id);
    const served = await client.cdn.serve({ assetId: asset.id });
    expect(served.headers.get("content-length")).toBe("3");
    // Like the CDN, only images carry an ETag (their bytes never change).
    expect(served.headers.get("etag")).toBeNull();
    expect(served.url).toBe(client.cdn.getAssetUrl({ assetId: asset.id, resource: "rendered" }));
    const head = await client.cdn.serve({ assetId: asset.id, init: { method: "HEAD" } });
    expect(await head.text()).toBe("");
  });
});

describe("MockCalmLensServerClient project settings update", () => {
  it("changes only the settings sent, replaces arrays whole and resets a null one", async () => {
    const client = createClient();
    const before = await client.projects.retrieveSettings();
    const patched = await client.projects.updateSettings({
      revision: before.revision,
      settings: {
        humanReview: { uncertaintyMarginPercent: 5 },
        remoteUrlRule: { mode: "deny", domains: ["a.example", "b.example"] },
      },
    });
    expect(patched.settings.humanReview).toEqual({
      ...before.settings.humanReview,
      uncertaintyMarginPercent: 5,
    });
    expect(patched.settings.retainContent).toBe(before.settings.retainContent);
    const replaced = await client.projects.updateSettings({
      settings: { remoteUrlRule: { domains: ["c.example"] } },
    });
    expect(replaced.settings.remoteUrlRule).toEqual({ mode: "deny", domains: ["c.example"] });
    const reset = await client.projects.updateSettings({ settings: { remoteUrlRule: null } });
    expect(reset.settings.remoteUrlRule).toEqual(before.settings.remoteUrlRule);
    expect(reset.settings.humanReview.uncertaintyMarginPercent).toBe(5);
    expect(
      await caught(
        client.projects.updateSettings({
          revision: before.revision,
          settings: { retainContent: true },
        }),
      ),
    ).toMatchObject({ status: 409 });
  });
});

describe("MockCalmLensServerClient events since", () => {
  it("lists the events from a time on, and refuses since with a cursor", async () => {
    let clock = 1_700_000_000_000;
    const client = createClient({ now: () => clock });
    await client.text.classify({ text: "first" });
    clock = 1_700_000_100_000;
    const second = await client.text.classify({ text: "second" });
    const { items } = await client.events.list({ since: clock });
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((event) => event.createdAt >= clock)).toBe(true);
    expect(items.every((event) => event.resource?.id === second.id)).toBe(true);
    const all = await client.events.list({ since: 0 });
    expect(all.items.length).toBeGreaterThan(items.length);
    expect(await caught(client.events.list({ since: 0, cursor: all.nextCursor }))).toMatchObject({
      code: "validation/invalid-request",
      details: { issues: [{ path: "since" }] },
    });
  });
});

describe("MockCalmLensServerClient context", () => {
  const kept = { processingOptions: { retainContent: true } };

  it("lists the posts it doesn't have as missingItems", async () => {
    const client = createClient();
    const post = await client.text.classify({ text: "the post", ...kept });
    const unknown = "asset_00000000000000009999";
    const reply = await client.text.classify({
      text: "a reply",
      context: { items: [{ assetId: post.id }, { assetId: unknown }] },
    });
    expect(reply.context).toEqual({
      items: [{ assetId: post.id }],
      missingItems: [{ assetId: unknown }],
    });
  });

  it("reads a post another client stored in the same storage", async () => {
    const mockOptions = {
      databaseStorage: new InMemoryMockDatabaseStorage(),
      imageStorage: new InMemoryMockImageStorage(),
    };
    const post = await createClient(mockOptions).text.classify({ text: "the post", ...kept });
    const later = createClient({
      ...mockOptions,
      createId: (prefix) => `${prefix}_${"9".repeat(20)}`,
    });
    const reply = await later.text.classify({
      text: "a reply",
      context: { items: [{ assetId: post.id }] },
    });
    expect(reply.context).toEqual({ items: [{ assetId: post.id }] });
  });

  it("refuses a post whose content isn't retained", async () => {
    const client = createClient();
    const post = await client.text.classify({
      text: "the post",
      processingOptions: { retainContent: false },
    });
    expect(
      await caught(
        client.text.classify({ text: "a reply", context: { items: [{ assetId: post.id }] } }),
      ),
    ).toMatchObject({ code: "context/content-not-retained", details: { assetId: post.id } });
  });
});

describe("CalmLensError request identity", () => {
  it("carries the request's idempotency key and the upload's external ID", async () => {
    const client = createClient();
    client.failNextRequest("transport-error", { operation: "text.classify" });
    const error = (await caught(
      client.text.classify(
        { text: "hello", externalId: "comment-7" },
        { idempotencyKey: "classify-7" },
      ),
    )) as CalmLensError;
    expect(error.code).toBe("sdk/transport-error");
    expect(error.idempotencyKey).toBe("classify-7");
    expect(error.externalId).toBe("comment-7");
    // The same key finds whether the upload landed.
    const retried = await client.text.classify(
      { text: "hello", externalId: "comment-7" },
      { idempotencyKey: "classify-7" },
    );
    expect(retried.externalId).toBe("comment-7");
  });
});

describe("MockCalmLensServerClient policy settings patch", () => {
  it("changes only the categories and fields sent", async () => {
    const client = createClient();
    const { items } = await client.policies.list();
    const policy = await client.policies.retrieve({ policyId: items[0]!.id });
    const updated = await client.policies.update({
      policyId: policy.id,
      revision: policy.revision,
      settings: { categorySettings: { profanity: { action: "block", allowances: [] } } },
    });
    expect(updated.settings.categorySettings.profanity).toEqual({
      ...policy.settings.categorySettings.profanity,
      action: "block",
      allowances: [],
    });
    expect(updated.settings.categorySettings.violence).toEqual(
      policy.settings.categorySettings.violence,
    );
  });

  it("keeps review on a category's action and on its rules", async () => {
    const client = createClient();
    const { items } = await client.policies.list();
    const { categorySettings } = items[0]!.settings;
    const spam = {
      action: "limit" as const,
      allowances: [],
      restrictions: [{ when: ["spam-promotion" as const], action: "block" as const, review: true }],
      review: true,
    };
    const created = await client.policies.create({
      name: "Reviewed",
      settings: { categorySettings: { ...categorySettings, spam } },
    });
    expect(created.settings.categorySettings.spam).toEqual(spam);
    const updated = await client.policies.update({
      policyId: created.id,
      revision: created.revision,
      settings: { categorySettings: { spam: { review: false }, profanity: { review: true } } },
    });
    expect(updated.settings.categorySettings.spam).toEqual({ ...spam, review: false });
    expect(updated.settings.categorySettings.profanity.review).toBe(true);
  });
});

describe("AssetFilter", () => {
  it("treats punctuation in a value as data within a group", async () => {
    const client = createClient();
    const tricky = 'Summer, "trip";(a)\\b';
    const match = await client.assets.classify(
      text("photo", { externalId: tricky, tags: ["new,home"] }),
    );
    await client.assets.classify(text("other", { externalId: "other", tags: ["new"] }));
    const page = await client.assets.list({
      filter: f.and(f.externalId.eq(tricky), f.tags.oneOf("new,home")),
    });
    expect(page.items.map((asset) => asset.id)).toEqual([match.id]);
  });
  it("applies a decision to the entire disjunction", async () => {
    const client = createClient();
    const match = await client.assets.classify(text("one"));
    await client.assets.create(text("two"));
    const page = await client.assets.list({
      filter: f.and(f.decision.eq("allowed"), f.or(f.name.eq("two"), f.name.eq("one"))),
    });
    expect(page.items.map((asset) => asset.id)).toEqual([match.id]);
  });
  it("queues a new version without changing the approved lookup", async () => {
    const client = createClient();
    const original = await client.assets.classify(text("one", { externalId: "article" }));
    const next = await client.assets.createVersion({ ...text("two"), externalId: "article" });
    expect(next.id).not.toBe(original.id);
    expect((await client.assets.retrieveByExternalId({ externalId: "article" })).id).toBe(
      original.id,
    );
  });
});
