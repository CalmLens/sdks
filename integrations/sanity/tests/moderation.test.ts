import { describe, expect, test } from "bun:test";
import { documentParts } from "../src/content.js";
import { holdDocumentId } from "../src/hold.js";
import { externalIdFor, parseExternalId } from "../src/moderation.js";
import { badgeFor } from "../src/studio/badge.js";
import { DATASET, post, setup } from "./FakeSanity.js";

const IMAGE_URL = "https://cdn.sanity.io/images/p1/production/abc-10x10.png";
const IMAGE_ID = "image-abc-10x10-png";

const withImage = (sanity: ReturnType<typeof setup>["sanity"]) => {
  sanity.put({ _id: IMAGE_ID, _type: "sanity.imageAsset", url: IMAGE_URL });
  return { _type: "image", asset: { _type: "reference", _ref: IMAGE_ID }, alt: "A cat" };
};

const assetFor = async (
  s: ReturnType<typeof setup>,
  documentId: string,
  kind: "text" | "image",
  document = s.sanity.documents.get(documentId) ?? s.sanity.documents.get(`drafts.${documentId}`),
) => {
  const part = documentParts(document!, s.moderator.options).find((p) => p.kind === kind)!;
  return s.client.assets.retrieveByExternalId({
    externalId: externalIdFor(DATASET, documentId, part),
  });
};

describe("moderating published documents", () => {
  test("an allowed document stays published, untouched", async () => {
    const { sanity, moderator } = setup();
    sanity.put(post("p1", "Hello"));
    expect(await moderator.moderateDocument("p1")).toBe("none");
    expect(sanity.documents.has("p1")).toBe(true);
    expect(sanity.writes).toEqual([]);
  });

  test("a document with blocked text is unpublished, its content kept as the draft, and marked held", async () => {
    const { sanity, moderator } = setup();
    sanity.put(post("p1", "Hello", "Something forbidden."));
    expect(await moderator.moderateDocument("p1")).toBe("held");
    expect(sanity.documents.has("p1")).toBe(false);
    expect(sanity.documents.get("drafts.p1")).toMatchObject({ _type: "post", title: "Hello" });
    expect(sanity.documents.get(holdDocumentId("p1"))).toMatchObject({ documentId: "p1" });
    // The Studio badge reads the record the service wrote.
    expect(badgeFor(sanity.documents.get(holdDocumentId("p1")) as never)).not.toBeNull();
  });

  test("an editor's newer draft is kept when the published document is held", async () => {
    const { sanity, moderator } = setup();
    sanity.put(post("p1", "Hello", "Something forbidden."));
    sanity.put(post("drafts.p1", "Hello, edited"));
    await moderator.moderateDocument("p1");
    expect(sanity.documents.get("drafts.p1")?.title).toBe("Hello, edited");
  });

  test("a blocked image holds the document", async () => {
    const { sanity, client, moderator } = setup();
    client.serveUrl(IMAGE_URL, { content: "forbidden pixels", type: "text/plain" });
    sanity.put(post("p1", "Hello", "Fine words.", { mainImage: withImage(sanity) }));
    expect(await moderator.moderateDocument("p1")).toBe("held");
  });

  test("images aren't sent when image moderation is off", async () => {
    const { sanity, client, moderator } = setup({ images: false });
    client.serveUrl(IMAGE_URL, { content: "forbidden pixels", type: "text/plain" });
    sanity.put(post("p1", "Hello", "Fine words.", { mainImage: withImage(sanity) }));
    expect(await moderator.moderateDocument("p1")).toBe("none");
    expect(client.callsTo("assets.classify")).toHaveLength(0);
  });

  test("age-restricted content is held by default and published when allowed", async () => {
    const held = setup();
    held.sanity.put(post("p1", "Hello", "Something mature."));
    expect(await held.moderator.moderateDocument("p1")).toBe("held");
    const shown = setup({ ageRestricted: "show" });
    shown.sanity.put(post("p1", "Hello", "Something mature."));
    expect(await shown.moderator.moderateDocument("p1")).toBe("none");
  });

  test("when CalmLens can't be reached the document is held, unless onError is show", async () => {
    for (const [onError, result] of [
      ["hold", "held"],
      ["show", "none"],
    ] as const) {
      const { sanity, client, moderator } = setup({ onError });
      sanity.put(post("p1", "Hello"));
      client.failRequests("transport-error");
      expect(await moderator.moderateDocument("p1")).toBe(result);
    }
  });

  test("publishing the same content again reuses CalmLens's decision", async () => {
    const { sanity, client, moderator } = setup();
    const document = post("p1", "Hello", "Something forbidden.");
    sanity.put(document);
    await moderator.moderateDocument("p1");
    sanity.put(document);
    expect(await moderator.moderateDocument("p1")).toBe("held");
    expect(client.callsTo("text.classify")).toHaveLength(1);
  });

  test("an editor publishing a held document with allowed content clears the hold", async () => {
    const { sanity, moderator } = setup();
    sanity.put(post("p1", "Hello", "Something forbidden."));
    await moderator.moderateDocument("p1");
    sanity.documents.delete("drafts.p1");
    sanity.put(post("p1", "Hello", "Something kind."));
    expect(await moderator.moderateDocument("p1")).toBe("none");
    expect(sanity.documents.has(holdDocumentId("p1"))).toBe(false);
    expect(sanity.documents.has("p1")).toBe(true);
  });

  test("drafts and release versions aren't moderated", async () => {
    const { sanity, client, moderator } = setup();
    sanity.put(post("drafts.p1", "Hello", "Something forbidden."));
    expect(await moderator.moderateDocument("drafts.p1")).toBe("none");
    expect(await moderator.moderateDocument("versions.r1.p1")).toBe("none");
    expect(client.calls).toHaveLength(0);
  });
});

describe("applying later decisions", () => {
  test("a published document CalmLens later blocks is unpublished", async () => {
    const s = setup();
    s.sanity.put(post("p1", "Hello"));
    await s.moderator.moderateDocument("p1");
    const asset = await assetFor(s, "p1", "text");
    expect(await s.moderator.apply(await s.client.decide(asset.id, "blocked"))).toBe("held");
    expect(s.sanity.documents.has("p1")).toBe(false);
    expect(s.sanity.documents.has(holdDocumentId("p1"))).toBe(true);
  });

  test("a held draft is published again, and the hold cleared, once everything in it is allowed", async () => {
    const s = setup();
    s.client.serveUrl(IMAGE_URL, { content: "slow pixels", type: "text/plain" });
    s.sanity.put(
      post("p1", "Hello", "Something forbidden-looking.", { mainImage: withImage(s.sanity) }),
    );
    expect(await s.moderator.moderateDocument("p1")).toBe("held");
    const text = await assetFor(s, "p1", "text");
    const image = await assetFor(s, "p1", "image");
    expect(await s.moderator.apply(await s.client.decide(text.id, "allowed"))).toBe("none");
    expect(s.sanity.documents.has("p1")).toBe(false);
    expect(await s.moderator.apply(await s.client.completeProcessing(image.id, "allowed"))).toBe(
      "released",
    );
    expect(s.sanity.documents.get("p1")?.title).toBe("Hello");
    expect(s.sanity.documents.has("drafts.p1")).toBe(false);
    expect(s.sanity.documents.has(holdDocumentId("p1"))).toBe(false);
  });

  test("an allow doesn't publish a draft the integration didn't hold", async () => {
    const s = setup();
    s.sanity.put(post("p1", "Hello"));
    await s.moderator.moderateDocument("p1");
    const asset = await assetFor(s, "p1", "text");
    const document = s.sanity.documents.get("p1")!;
    s.sanity.documents.delete("p1");
    s.sanity.put({ ...document, _id: "drafts.p1" });
    expect(await s.moderator.apply(await s.client.decide(asset.id, "allowed"))).toBe("none");
    expect(s.sanity.documents.has("p1")).toBe(false);
  });

  test("a decision about content the document no longer has changes nothing", async () => {
    const s = setup();
    s.sanity.put(post("p1", "Hello"));
    await s.moderator.moderateDocument("p1");
    const asset = await assetFor(s, "p1", "text");
    s.sanity.put(post("p1", "Edited"));
    expect(await s.moderator.apply(await s.client.decide(asset.id, "blocked"))).toBe("none");
    expect(s.sanity.documents.has("p1")).toBe(true);
  });

  test("decisions about another dataset's documents are ignored", async () => {
    const s = setup();
    s.sanity.put(post("p1", "Hello"));
    const asset = await s.client.text.classify({
      text: "forbidden",
      externalId: "sanity/staging/p1/text-x",
    });
    expect(await s.moderator.apply(asset)).toBe("none");
    expect(s.sanity.writes).toEqual([]);
  });
});

test("external IDs round-trip", () => {
  expect(parseExternalId("sanity/production/p1/text-abc")).toEqual({
    dataset: "production",
    documentId: "p1",
    fingerprint: "text-abc",
  });
  expect(parseExternalId("ghost/posts/p1/x")).toBeNull();
  expect(parseExternalId("p1")).toBeNull();
});
