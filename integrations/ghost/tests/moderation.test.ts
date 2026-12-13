import { describe, expect, test } from "bun:test";
import { postParts } from "../src/content.js";
import { externalIdFor, parseExternalId } from "../src/moderation.js";
import { latestEvent, setup } from "./FakeGhost.js";

const IMAGE = "https://ghost.test/content/images/cat.png";

describe("moderating a published post", () => {
  test("a post CalmLens allows stays published and is left alone", async () => {
    const { ghost, moderator } = setup();
    ghost.add("posts", { id: "p1", title: "Hello", html: "<p>A calm post</p>" });
    expect(await moderator.moderatePost("posts", "p1")).toBe("none");
    expect(ghost.updates).toEqual([]);
  });

  test("a post with blocked text goes back to draft with the held tag, keeping its tags", async () => {
    const { ghost, moderator } = setup();
    ghost.add("posts", {
      id: "p1",
      title: "Hello",
      html: "<p>A forbidden post</p>",
      tags: [{ id: "t1", name: "News" }],
    });
    expect(await moderator.moderatePost("posts", "p1")).toBe("held");
    const post = ghost.posts.get("p1")!;
    expect(post.status).toBe("draft");
    expect(post.tags?.map((tag) => tag.name)).toEqual(["News", "#calmlens-held"]);
  });

  test("a page is moderated like a post", async () => {
    const { ghost, moderator } = setup();
    ghost.add("pages", { id: "g1", title: "About", html: "<p>forbidden</p>" });
    expect(await moderator.moderatePost("pages", "g1")).toBe("held");
    expect(ghost.updates[0]?.resource).toBe("pages");
  });

  test("a blocked image holds the post; images can be left out", async () => {
    for (const images of [true, false]) {
      const { ghost, client, moderator } = setup({ images });
      client.serveUrl(IMAGE, { content: "forbidden pixels", type: "text/plain" });
      ghost.add("posts", {
        id: "p1",
        title: "Cats",
        html: `<p>Look</p><img src="${IMAGE}" alt="A cat">`,
      });
      expect(await moderator.moderatePost("posts", "p1")).toBe(images ? "held" : "none");
    }
  });

  test("drafts aren't moderated", async () => {
    const { ghost, client, moderator } = setup();
    ghost.add("posts", { id: "p1", title: "forbidden", status: "draft" });
    expect(await moderator.moderatePost("posts", "p1")).toBe("none");
    expect(client.calls).toEqual([]);
  });

  test("age-restricted text is held unless ageRestricted is show", async () => {
    for (const ageRestricted of ["hold", "show"] as const) {
      const { ghost, moderator } = setup({ ageRestricted });
      ghost.add("posts", { id: "p1", title: "A mature story" });
      expect(await moderator.moderatePost("posts", "p1")).toBe(
        ageRestricted === "hold" ? "held" : "none",
      );
    }
  });

  test("when CalmLens fails, onError decides", async () => {
    for (const onError of ["hold", "show"] as const) {
      const { ghost, client, moderator } = setup({ onError });
      ghost.add("posts", { id: "p1", title: "Hello" });
      client.failRequests("transport-error");
      expect(await moderator.moderatePost("posts", "p1")).toBe(
        onError === "hold" ? "held" : "none",
      );
    }
  });

  test("an edit that changes nothing CalmLens reads isn't sent again", async () => {
    const { ghost, client, moderator } = setup();
    ghost.add("posts", { id: "p1", title: "Hello", html: "<p>Text</p>" });
    await moderator.moderatePost("posts", "p1");
    await moderator.moderatePost("posts", "p1");
    expect(client.callsTo("text.classify")).toHaveLength(1);
  });
});

describe("later decisions", () => {
  test("a reviewer's block takes a published post down", async () => {
    const { ghost, client, moderator } = setup();
    const post = ghost.add("posts", { id: "p1", title: "Hello" });
    await moderator.moderatePost("posts", "p1");
    const [part] = postParts(post, moderator.options);
    const asset = await client.assets.retrieveByExternalId({
      externalId: externalIdFor("posts", "p1", part!),
    });
    expect(await moderator.apply(await client.decide(asset.id, "blocked"))).toBe("held");
    expect(ghost.posts.get("p1")?.status).toBe("draft");
  });

  test("a held post is published again, without the held tag, once everything in it is allowed", async () => {
    const { ghost, client, moderator } = setup();
    client.serveUrl(IMAGE, { content: "slow pixels", type: "text/plain" });
    const post = ghost.add("posts", {
      id: "p1",
      title: "A forbidden-looking title",
      feature_image: IMAGE,
    });
    expect(await moderator.moderatePost("posts", "p1")).toBe("held");
    const [text, image] = postParts(post, moderator.options);
    const textAsset = await client.assets.retrieveByExternalId({
      externalId: externalIdFor("posts", "p1", text!),
    });
    const imageAsset = await client.assets.retrieveByExternalId({
      externalId: externalIdFor("posts", "p1", image!),
    });
    // The text is allowed, but the image is still undecided: the post stays held.
    expect(await moderator.apply(await client.decide(textAsset.id, "allowed"))).toBe("none");
    expect(await moderator.apply(await client.completeProcessing(imageAsset.id, "allowed"))).toBe(
      "released",
    );
    expect(ghost.posts.get("p1")?.status).toBe("published");
    expect(ghost.posts.get("p1")?.tags).toEqual([]);
  });

  test("an allow doesn't publish a draft the integration didn't hold", async () => {
    const { ghost, client, moderator } = setup();
    const post = ghost.add("posts", { id: "p1", title: "Hello" });
    await moderator.moderatePost("posts", "p1");
    post.status = "draft";
    const asset = await latestEvent(client).then((event) =>
      client.assets.retrieve({ assetId: event.resource!.id }),
    );
    expect(await moderator.apply(asset)).toBe("none");
    expect(post.status).toBe("draft");
  });

  test("a decision about text the post no longer has changes nothing", async () => {
    const { ghost, client, moderator } = setup();
    const post = ghost.add("posts", { id: "p1", title: "Hello" });
    await moderator.moderatePost("posts", "p1");
    const [part] = postParts(post, moderator.options);
    const asset = await client.assets.retrieveByExternalId({
      externalId: externalIdFor("posts", "p1", part!),
    });
    post.title = "Edited";
    expect(await moderator.apply(await client.decide(asset.id, "blocked"))).toBe("none");
    expect(post.status).toBe("published");
  });
});

test("external IDs round-trip", () => {
  expect(parseExternalId(externalIdFor("pages", "abc", { fingerprint: "text-1" }))).toEqual({
    resource: "pages",
    postId: "abc",
    fingerprint: "text-1",
  });
  expect(parseExternalId("ghost/tags/abc/x")).toBeNull();
  expect(parseExternalId("post-1")).toBeNull();
});
