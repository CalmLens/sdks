import { describe, expect, test } from "bun:test";
import { entityParts } from "../src/content.js";
import type { Kind } from "../src/contentfulApi.js";
import { externalIdFor, parseExternalId } from "../src/moderation.js";
import { articleFields, IMAGE_URL, imageFields, setup } from "./FakeContentful.js";

const heldTags = (entity: { metadata?: { tags?: { sys: { id: string } }[] } } | undefined) =>
  (entity?.metadata?.tags ?? []).map((tag) => tag.sys.id);

const assetFor = async (
  s: ReturnType<typeof setup>,
  kind: Kind,
  id: string,
  part: "text" | "file",
) => {
  const entity = s.contentful.get(kind, id)!;
  const found = entityParts(entity, s.moderator.options).find((p) => p.kind === part)!;
  return s.client.assets.retrieveByExternalId({
    externalId: externalIdFor(s.api, kind, id, found),
  });
};

describe("moderating published entries and assets", () => {
  test("an allowed entry stays published, untouched", async () => {
    const { contentful, moderator } = setup();
    const entry = contentful.add("entries", "e1", articleFields("Hello"));
    expect(await moderator.moderate(structuredClone(entry))).toBe("none");
    expect(contentful.get("entries", "e1")?.sys.publishedVersion).toBe(1);
    expect(contentful.writes).toEqual([]);
  });

  test("an entry with blocked text is unpublished, keeping its content, and tagged held", async () => {
    const { contentful, moderator } = setup();
    const entry = contentful.add("entries", "e1", articleFields("Hello", "Something forbidden."));
    expect(await moderator.moderate(structuredClone(entry))).toBe("held");
    const stored = contentful.get("entries", "e1");
    expect(stored?.sys.publishedVersion).toBeUndefined();
    expect(stored?.fields.title).toEqual({ "en-US": "Hello" });
    expect(heldTags(stored)).toEqual(["calmlensHeld"]);
    expect(contentful.tags.get("calmlensHeld")).toMatchObject({ sys: { visibility: "private" } });
  });

  test("text in any locale counts", async () => {
    const { contentful, moderator } = setup();
    const entry = contentful.add("entries", "e1", {
      title: { "en-US": "Hello", "de-DE": "Etwas forbidden" },
    });
    expect(await moderator.moderate(structuredClone(entry))).toBe("held");
  });

  test("an asset with a blocked image is unpublished", async () => {
    const { contentful, client, moderator } = setup();
    client.serveUrl(IMAGE_URL, { content: "forbidden pixels", type: "text/plain" });
    const asset = contentful.add("assets", "a1", imageFields());
    expect(await moderator.moderate(structuredClone(asset))).toBe("held");
    expect(contentful.get("assets", "a1")?.sys.publishedVersion).toBeUndefined();
  });

  test("files aren't sent when file moderation is off", async () => {
    const { contentful, client, moderator } = setup({ files: false });
    client.serveUrl(IMAGE_URL, { content: "forbidden pixels", type: "text/plain" });
    const asset = contentful.add("assets", "a1", imageFields());
    expect(await moderator.moderate(structuredClone(asset))).toBe("none");
    expect(client.callsTo("assets.classify")).toHaveLength(0);
  });

  test("the published content the webhook sent is moderated, not a later draft", async () => {
    const { contentful, moderator } = setup();
    const entry = structuredClone(
      contentful.add("entries", "e1", articleFields("Hello", "Something forbidden.")),
    );
    contentful.edit("entries", "e1", articleFields("Hello", "Rewritten kindly."));
    expect(await moderator.moderate(entry)).toBe("held");
    // The editor's draft is kept.
    expect(contentful.get("entries", "e1")?.fields).toEqual(
      articleFields("Hello", "Rewritten kindly."),
    );
  });

  test("age-restricted content is held by default and published when allowed", async () => {
    for (const [ageRestricted, result] of [
      ["hold", "held"],
      ["show", "none"],
    ] as const) {
      const { contentful, moderator } = setup({ ageRestricted });
      const entry = contentful.add("entries", "e1", articleFields("Something mature"));
      expect(await moderator.moderate(structuredClone(entry))).toBe(result);
    }
  });

  test("when CalmLens can't be reached the entry is held, unless onError is show", async () => {
    for (const [onError, result] of [
      ["hold", "held"],
      ["show", "none"],
    ] as const) {
      const { contentful, client, moderator } = setup({ onError });
      const entry = contentful.add("entries", "e1", articleFields("Hello"));
      client.failRequests("transport-error");
      expect(await moderator.moderate(structuredClone(entry))).toBe(result);
    }
  });

  test("publishing the same content again reuses CalmLens's decision", async () => {
    const { contentful, client, moderator } = setup();
    const entry = contentful.add("entries", "e1", articleFields("Hello"));
    await moderator.moderate(structuredClone(entry));
    await moderator.moderate(structuredClone(entry));
    expect(client.callsTo("text.classify")).toHaveLength(1);
  });
});

describe("applying later decisions", () => {
  test("a published entry CalmLens later blocks is unpublished and tagged", async () => {
    const s = setup();
    const entry = s.contentful.add("entries", "e1", articleFields("Hello"));
    await s.moderator.moderate(structuredClone(entry));
    const asset = await assetFor(s, "entries", "e1", "text");
    expect(await s.moderator.apply(await s.client.decide(asset.id, "blocked"))).toBe("held");
    expect(s.contentful.get("entries", "e1")?.sys.publishedVersion).toBeUndefined();
    expect(heldTags(s.contentful.get("entries", "e1"))).toEqual(["calmlensHeld"]);
  });

  test("a held asset is published again, untagged, once everything in it is allowed", async () => {
    const s = setup();
    s.client.serveUrl(IMAGE_URL, { content: "slow pixels", type: "text/plain" });
    const asset = s.contentful.add("assets", "a1", imageFields("A forbidden-looking title"));
    expect(await s.moderator.moderate(structuredClone(asset))).toBe("held");
    const text = await assetFor(s, "assets", "a1", "text");
    const file = await assetFor(s, "assets", "a1", "file");
    expect(await s.moderator.apply(await s.client.decide(text.id, "allowed"))).toBe("none");
    expect(s.contentful.get("assets", "a1")?.sys.publishedVersion).toBeUndefined();
    expect(await s.moderator.apply(await s.client.completeProcessing(file.id, "allowed"))).toBe(
      "released",
    );
    expect(s.contentful.get("assets", "a1")?.sys.publishedVersion).toBeNumber();
    expect(heldTags(s.contentful.get("assets", "a1"))).toEqual([]);
  });

  test("an allow doesn't publish an entry an editor unpublished", async () => {
    const s = setup();
    const entry = s.contentful.add("entries", "e1", articleFields("Hello"));
    await s.moderator.moderate(structuredClone(entry));
    const asset = await assetFor(s, "entries", "e1", "text");
    delete s.contentful.get("entries", "e1")!.sys.publishedVersion;
    expect(await s.moderator.apply(await s.client.decide(asset.id, "allowed"))).toBe("none");
    expect(s.contentful.get("entries", "e1")?.sys.publishedVersion).toBeUndefined();
  });

  test("a decision about content the entry no longer has changes nothing", async () => {
    const s = setup();
    const entry = s.contentful.add("entries", "e1", articleFields("Hello"));
    await s.moderator.moderate(structuredClone(entry));
    const asset = await assetFor(s, "entries", "e1", "text");
    s.contentful.edit("entries", "e1", articleFields("Edited"));
    expect(await s.moderator.apply(await s.client.decide(asset.id, "blocked"))).toBe("none");
    expect(s.contentful.get("entries", "e1")?.sys.publishedVersion).toBe(1);
  });

  test("decisions about another environment are ignored", async () => {
    const s = setup();
    s.contentful.add("entries", "e1", articleFields("Hello"));
    const asset = await s.client.text.classify({
      text: "forbidden",
      externalId: "contentful/space1/staging/entries/e1/text-x",
    });
    expect(await s.moderator.apply(asset)).toBe("none");
    expect(s.contentful.writes).toEqual([]);
  });
});

test("external IDs round-trip", () => {
  expect(parseExternalId("contentful/s/master/assets/a1/file-1")).toEqual({
    spaceId: "s",
    environmentId: "master",
    kind: "assets",
    id: "a1",
    fingerprint: "file-1",
  });
  expect(parseExternalId("contentful/s/master/tags/a1/x")).toBeNull();
  expect(parseExternalId("sanity/production/p1/x")).toBeNull();
});
