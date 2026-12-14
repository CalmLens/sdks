import { describe, expect, test } from "bun:test";
import { externalIdFor, parseExternalId } from "../src/moderation.js";
import {
  CLOUD_NAME,
  SAMPLE_IMAGE_URL,
  SAMPLE_RAW_URL,
  SAMPLE_VIDEO_URL,
  setup,
} from "./FakeCloudinary.js";

describe("moderating uploaded Cloudinary assets", () => {
  test("an allowed image without manual moderation needs no update", async () => {
    const { cloudinary, client, moderator } = setup();
    client.serveUrl(SAMPLE_IMAGE_URL, { content: "clean pixels", type: "image/jpeg" });
    const resource = cloudinary.add("folder/sample.jpg", { url: SAMPLE_IMAGE_URL });
    expect(await moderator.moderate(cloudinary.webhookFor(resource))).toBe("none");
    expect(cloudinary.updates).toEqual([]);
  });

  test("an allowed image uploaded with pending manual moderation is approved", async () => {
    const { cloudinary, client, moderator } = setup();
    client.serveUrl(SAMPLE_IMAGE_URL, { content: "clean pixels", type: "image/jpeg" });
    const resource = cloudinary.add("folder/sample.jpg", {
      url: SAMPLE_IMAGE_URL,
      manualPending: true,
    });
    expect(await moderator.moderate(cloudinary.webhookFor(resource))).toBe("released");
    expect(cloudinary.updates).toHaveLength(1);
    expect(cloudinary.get("folder/sample.jpg")?.moderation_status).toBe("approved");
    expect(cloudinary.invalidations).toEqual(["folder/sample.jpg"]);
  });

  test("a blocked image is rejected, tagged calmlens_held, and invalidated on the CDN", async () => {
    const { cloudinary, client, moderator } = setup();
    client.serveUrl(SAMPLE_IMAGE_URL, { content: "forbidden pixels", type: "image/jpeg" });
    const resource = cloudinary.add("folder/sample.jpg", {
      url: SAMPLE_IMAGE_URL,
      tags: ["catalog"],
    });
    expect(await moderator.moderate(cloudinary.webhookFor(resource))).toBe("held");
    const stored = cloudinary.get("folder/sample.jpg");
    expect(stored?.moderation_status).toBe("rejected");
    expect(stored?.tags).toEqual(["catalog", "calmlens_held"]);
    expect(cloudinary.invalidations).toEqual(["folder/sample.jpg"]);
  });

  test("restrictAccess toggles token-based access_control on hold and release", async () => {
    const s = setup({ restrictAccess: true });
    s.client.serveUrl(SAMPLE_IMAGE_URL, { content: "forbidden pixels", type: "image/jpeg" });
    const resource = s.cloudinary.add("folder/sample.jpg", { url: SAMPLE_IMAGE_URL });
    expect(await s.moderator.moderate(s.cloudinary.webhookFor(resource))).toBe("held");
    expect(s.cloudinary.get("folder/sample.jpg")?.access_control).toEqual([
      { access_type: "token" },
    ]);

    const asset = await s.client.assets.retrieveByExternalId({
      externalId: externalIdFor(CLOUD_NAME, "image", "upload", "folder/sample.jpg", 1),
    });
    expect(await s.moderator.apply(await s.client.decide(asset.id, "allowed"))).toBe("released");
    expect(s.cloudinary.get("folder/sample.jpg")?.access_control).toEqual([
      { access_type: "anonymous" },
    ]);
    expect(s.cloudinary.get("folder/sample.jpg")?.tags).toEqual([]);
  });

  test("videos are moderated by default while raw files require opt-in via resourceTypes", async () => {
    const { cloudinary, client, moderator } = setup();
    client.serveUrl(SAMPLE_VIDEO_URL, { content: "forbidden video", type: "video/mp4" });
    client.serveUrl(SAMPLE_RAW_URL, { content: "forbidden raw", type: "text/plain" });
    const video = cloudinary.add("clips/intro.mp4", {
      resourceType: "video",
      url: SAMPLE_VIDEO_URL,
    });
    const raw = cloudinary.add("docs/file.txt", { resourceType: "raw", url: SAMPLE_RAW_URL });

    expect(await moderator.moderate(cloudinary.webhookFor(video))).toBe("held");
    expect(await moderator.moderate(cloudinary.webhookFor(raw))).toBe("none");
    expect(cloudinary.get("clips/intro.mp4", "video")?.moderation_status).toBe("rejected");
    expect(cloudinary.get("docs/file.txt", "raw")?.moderation_status).toBeUndefined();

    const withRaw = setup({ resourceTypes: ["image", "video", "raw"] });
    withRaw.client.serveUrl(SAMPLE_RAW_URL, { content: "forbidden raw", type: "text/plain" });
    const raw2 = withRaw.cloudinary.add("docs/file.txt", {
      resourceType: "raw",
      url: SAMPLE_RAW_URL,
    });
    expect(await withRaw.moderator.moderate(withRaw.cloudinary.webhookFor(raw2))).toBe("held");
  });

  test("age-restricted content is held by default and allowed when ageRestricted is show", async () => {
    for (const [ageRestricted, result] of [
      ["hold", "held"],
      ["show", "none"],
    ] as const) {
      const { cloudinary, client, moderator } = setup({ ageRestricted });
      client.serveUrl(SAMPLE_IMAGE_URL, { content: "mature pixels", type: "image/jpeg" });
      const resource = cloudinary.add("folder/sample.jpg", { url: SAMPLE_IMAGE_URL });
      expect(await moderator.moderate(cloudinary.webhookFor(resource))).toBe(result);
    }
  });

  test("when CalmLens cannot be reached the asset is held unless onError is show", async () => {
    for (const [onError, result] of [
      ["hold", "held"],
      ["show", "none"],
    ] as const) {
      const { cloudinary, client, moderator } = setup({ onError });
      client.serveUrl(SAMPLE_IMAGE_URL, { content: "clean pixels", type: "image/jpeg" });
      const resource = cloudinary.add("folder/sample.jpg", { url: SAMPLE_IMAGE_URL });
      client.failRequests("transport-error");
      expect(await moderator.moderate(cloudinary.webhookFor(resource))).toBe(result);
    }
  });

  test("re-delivering the same upload webhook reuses CalmLens's decision", async () => {
    const { cloudinary, client, moderator } = setup();
    client.serveUrl(SAMPLE_IMAGE_URL, { content: "clean pixels", type: "image/jpeg" });
    const resource = cloudinary.add("folder/sample.jpg", { url: SAMPLE_IMAGE_URL });
    await moderator.moderate(cloudinary.webhookFor(resource));
    await moderator.moderate(cloudinary.webhookFor(resource));
    expect(client.callsTo("assets.classify")).toHaveLength(1);
  });
});

describe("applying later CalmLens decisions", () => {
  test("a previously allowed asset CalmLens later blocks is rejected and tagged", async () => {
    const s = setup();
    s.client.serveUrl(SAMPLE_IMAGE_URL, { content: "clean pixels", type: "image/jpeg" });
    const resource = s.cloudinary.add("folder/sample.jpg", { url: SAMPLE_IMAGE_URL });
    await s.moderator.moderate(s.cloudinary.webhookFor(resource));
    const asset = await s.client.assets.retrieveByExternalId({
      externalId: externalIdFor(CLOUD_NAME, "image", "upload", "folder/sample.jpg", 1),
    });
    expect(await s.moderator.apply(await s.client.decide(asset.id, "blocked"))).toBe("held");
    expect(s.cloudinary.get("folder/sample.jpg")?.moderation_status).toBe("rejected");
    expect(s.cloudinary.get("folder/sample.jpg")?.tags).toEqual(["calmlens_held"]);
  });

  test("a held pending asset is approved and untagged once processing completes as allowed", async () => {
    const s = setup();
    s.client.serveUrl(SAMPLE_IMAGE_URL, { content: "slow pixels", type: "image/jpeg" });
    const resource = s.cloudinary.add("folder/sample.jpg", {
      url: SAMPLE_IMAGE_URL,
      tags: ["hero"],
    });
    expect(await s.moderator.moderate(s.cloudinary.webhookFor(resource))).toBe("held");
    const asset = await s.client.assets.retrieveByExternalId({
      externalId: externalIdFor(CLOUD_NAME, "image", "upload", "folder/sample.jpg", 1),
    });
    expect(await s.moderator.apply(await s.client.completeProcessing(asset.id, "allowed"))).toBe(
      "released",
    );
    expect(s.cloudinary.get("folder/sample.jpg")?.moderation_status).toBe("approved");
    expect(s.cloudinary.get("folder/sample.jpg")?.tags).toEqual(["hero"]);
  });

  test("a decision for an older asset version is ignored after overwrite", async () => {
    const s = setup();
    s.client.serveUrl(SAMPLE_IMAGE_URL, { content: "clean pixels", type: "image/jpeg" });
    const resource = s.cloudinary.add("folder/sample.jpg", { url: SAMPLE_IMAGE_URL, version: 1 });
    await s.moderator.moderate(s.cloudinary.webhookFor(resource));
    const asset = await s.client.assets.retrieveByExternalId({
      externalId: externalIdFor(CLOUD_NAME, "image", "upload", "folder/sample.jpg", 1),
    });
    s.cloudinary.bumpVersion("folder/sample.jpg");
    expect(await s.moderator.apply(await s.client.decide(asset.id, "blocked"))).toBe("none");
    expect(s.cloudinary.get("folder/sample.jpg")?.moderation_status).toBeUndefined();
  });

  test("decisions for another Cloudinary environment are ignored", async () => {
    const s = setup();
    s.cloudinary.add("folder/sample.jpg", { url: SAMPLE_IMAGE_URL });
    const asset = await s.client.text.classify({
      text: "forbidden",
      externalId: externalIdFor("other-cloud", "image", "upload", "folder/sample.jpg", 1),
    });
    expect(await s.moderator.apply(asset)).toBe("none");
    expect(s.cloudinary.updates).toEqual([]);
  });
});

test("external IDs round-trip", () => {
  const encoded = externalIdFor("demo-cloud", "image", "upload", "folder/sub/photo.jpg", 42);
  expect(encoded).toBe("cloudinary/demo-cloud/image/upload/42/folder%2Fsub%2Fphoto.jpg");
  expect(parseExternalId(encoded)).toEqual({
    cloudName: "demo-cloud",
    resourceType: "image",
    deliveryType: "upload",
    version: "42",
    publicId: "folder/sub/photo.jpg",
  });
  expect(parseExternalId("cloudinary/demo-cloud/other/upload/42/pic")).toBeNull();
  expect(parseExternalId("cloudinary/demo-cloud/image/upload/42/%E0%A4%A")).toBeNull();
  expect(parseExternalId("contentful/s/master/assets/a1/file")).toBeNull();
});
