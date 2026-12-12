import { describe, expect, test } from "bun:test";
import { contentHash, externalIdFor, parseExternalId } from "../src/server/moderation";
import { handleWebhook } from "../src/server/webhook";
import {
  ARTICLE,
  blocks,
  COMMENT,
  FakeValidationError,
  latestEventRequest,
  setup,
} from "./FakeStrapi";

const article = (title: string, body = "A calm afternoon.") => ({
  title,
  slug: "s",
  body: blocks(body),
  seo: { metaDescription: "About the afternoon" },
});

describe("publishing with Draft & Publish", () => {
  test("a draft CalmLens allows is published", async () => {
    const { strapi } = setup();
    const draft = await strapi.documents(ARTICLE).create({ data: article("Hello") });
    await strapi.documents(ARTICLE).publish({ documentId: draft.documentId as string });
    expect(strapi.row(ARTICLE, draft.documentId as string, "published")?.title).toBe("Hello");
  });

  test("a draft CalmLens blocks is refused with its asset and stays unpublished", async () => {
    const { strapi, client } = setup();
    const draft = await strapi
      .documents(ARTICLE)
      .create({ data: article("Hello", "a forbidden word") });
    const documentId = draft.documentId as string;
    const error = await strapi
      .documents(ARTICLE)
      .publish({ documentId })
      .catch((e) => e);
    expect(error).toBeInstanceOf(FakeValidationError);
    const [call] = client.callsTo("text.classify");
    const assetId = (error as FakeValidationError).details.calmlens as { assetId: string };
    expect(assetId.assetId).toBe(
      (await client.assets.retrieveByExternalId({ externalId: externalIdOf(call) })).id,
    );
    expect(strapi.row(ARTICLE, documentId, "published")).toBeUndefined();
  });

  test("text in components is moderated", async () => {
    const { strapi } = setup();
    const draft = await strapi.documents(ARTICLE).create({
      data: { ...article("Hello"), seo: { metaDescription: "forbidden" } },
    });
    const documentId = draft.documentId as string;
    await expect(strapi.documents(ARTICLE).publish({ documentId })).rejects.toBeInstanceOf(
      FakeValidationError,
    );
  });

  test("creating straight to published keeps blocked content as a draft", async () => {
    const { strapi } = setup();
    const saved = await strapi
      .documents(ARTICLE)
      .create({ data: article("forbidden"), status: "published" });
    const documentId = saved.documentId as string;
    expect(saved.publishedAt).toBeNull();
    expect(strapi.row(ARTICLE, documentId, "draft")?.title).toBe("forbidden");
    expect(strapi.row(ARTICLE, documentId, "published")).toBeUndefined();

    const allowed = await strapi
      .documents(ARTICLE)
      .create({ data: article("Fine"), status: "published" });
    expect(allowed.publishedAt).toBe("now");
  });

  test("publishing text CalmLens already decided doesn't classify it again", async () => {
    const { strapi, client } = setup();
    const draft = await strapi.documents(ARTICLE).create({ data: article("Hello") });
    const documentId = draft.documentId as string;
    await strapi.documents(ARTICLE).publish({ documentId });
    await strapi.documents(ARTICLE).publish({ documentId });
    expect(client.callsTo("text.classify")).toHaveLength(1);
    await strapi.documents(ARTICLE).update({ documentId, data: { title: "Edited" } });
    await strapi.documents(ARTICLE).publish({ documentId });
    expect(client.callsTo("text.classify")).toHaveLength(2);
  });

  test("when CalmLens fails, onError decides", async () => {
    for (const onError of ["hold", "show"] as const) {
      const { strapi, client } = setup({ onError });
      const draft = await strapi.documents(ARTICLE).create({ data: article("Hello") });
      const documentId = draft.documentId as string;
      client.failRequests("transport-error");
      const published = await strapi
        .documents(ARTICLE)
        .publish({ documentId })
        .then(() => true)
        .catch(() => false);
      expect(published).toBe(onError === "show");
    }
  });

  test("age-restricted text is held unless ageRestricted is show", async () => {
    for (const ageRestricted of ["hold", "show"] as const) {
      const { strapi } = setup({ ageRestricted });
      const draft = await strapi.documents(ARTICLE).create({ data: article("A mature theme") });
      const documentId = draft.documentId as string;
      await strapi
        .documents(ARTICLE)
        .publish({ documentId })
        .catch(() => undefined);
      expect(strapi.row(ARTICLE, documentId, "published") !== undefined).toBe(
        ageRestricted === "show",
      );
    }
  });
});

describe("types without Draft & Publish", () => {
  test("blocked text is refused and not saved; allowed text is saved and linked", async () => {
    const { strapi, client } = setup();
    await expect(
      strapi.documents(COMMENT).create({ data: { body: "forbidden" } }),
    ).rejects.toBeInstanceOf(FakeValidationError);
    expect(strapi.rows.size).toBe(0);

    const saved = await strapi.documents(COMMENT).create({ data: { body: "Nice post" } });
    const asset = await client.assets.retrieveByExternalId({
      externalId: externalIdFor(
        { uid: COMMENT, documentId: saved.documentId as string, locale: "" },
        contentHash("Nice post"),
      ),
    });
    expect(asset.classification.moderation.decision).toBe("allowed");
  });

  test("an update is moderated with the fields it doesn't change", async () => {
    const { strapi, client } = setup();
    strapi.models[COMMENT]!.attributes.title = { type: "string" };
    const saved = await strapi.documents(COMMENT).create({ data: { body: "Nice post" } });
    const documentId = saved.documentId as string;
    await strapi.documents(COMMENT).update({ documentId, data: { title: "Thanks" } });
    expect(classifiedText(client.callsTo("text.classify").at(-1))).toBe("Nice post\nThanks");
    await expect(
      strapi.documents(COMMENT).update({ documentId, data: { title: "forbidden" } }),
    ).rejects.toBeInstanceOf(FakeValidationError);
    expect(strapi.row(COMMENT, documentId, "draft")?.title).toBe("Thanks");
  });
});

describe("later decisions by webhook", () => {
  const publishArticle = async (s: ReturnType<typeof setup>, title: string) => {
    const draft = await s.strapi.documents(ARTICLE).create({ data: article(title) });
    const documentId = draft.documentId as string;
    await s.strapi.documents(ARTICLE).publish({ documentId });
    return documentId;
  };

  test("a reviewer's block unpublishes the entry", async () => {
    const s = setup();
    const documentId = await publishArticle(s, "Hello");
    await s.client.decide(await latestAsset(s.client), "blocked");
    const response = await handleWebhook(s.moderator, await latestEventRequest(s.client));
    expect(response).toEqual({ status: 200, body: { ok: true, result: "unpublished" } });
    expect(s.strapi.row(ARTICLE, documentId, "published")).toBeUndefined();
    expect(s.strapi.row(ARTICLE, documentId, "draft")?.title).toBe("Hello");
  });

  test("a reviewer's allow publishes the draft CalmLens held", async () => {
    const s = setup();
    const draft = await s.strapi.documents(ARTICLE).create({ data: article("forbidden but fine") });
    const documentId = draft.documentId as string;
    await s.strapi
      .documents(ARTICLE)
      .publish({ documentId })
      .catch(() => undefined);
    await s.client.decide(await latestAsset(s.client), "allowed");
    const response = await handleWebhook(s.moderator, await latestEventRequest(s.client));
    expect(response.body.result).toBe("published");
    expect(s.strapi.row(ARTICLE, documentId, "published")?.title).toBe("forbidden but fine");
  });

  test("a decision about text the entry no longer has changes nothing", async () => {
    const s = setup();
    const documentId = await publishArticle(s, "Hello");
    const assetId = await latestAsset(s.client);
    await s.strapi.documents(ARTICLE).update({ documentId, data: { title: "Edited" } });
    await s.strapi.documents(ARTICLE).publish({ documentId });
    await s.client.decide(assetId, "blocked");
    const request = await latestEventRequest(s.client);
    expect(request.event.resource?.id).toBe(assetId);
    expect((await handleWebhook(s.moderator, request)).body.result).toBe("none");
    expect(s.strapi.row(ARTICLE, documentId, "published")?.title).toBe("Edited");
  });

  test("a later block deletes an entry without Draft & Publish only with deleteBlocked", async () => {
    for (const deleteBlocked of [false, true]) {
      const s = setup({ deleteBlocked });
      const saved = await s.strapi.documents(COMMENT).create({ data: { body: "Nice post" } });
      await s.client.decide(await latestAsset(s.client), "blocked");
      const response = await handleWebhook(s.moderator, await latestEventRequest(s.client));
      expect(response.body.result).toBe(deleteBlocked ? "deleted" : "none");
      expect(s.strapi.row(COMMENT, saved.documentId as string, "draft") === undefined).toBe(
        deleteBlocked,
      );
    }
  });

  test("a delivery with a wrong signature is refused and changes nothing", async () => {
    const s = setup();
    const documentId = await publishArticle(s, "Hello");
    await s.client.decide(await latestAsset(s.client), "blocked");
    const request = await latestEventRequest(s.client, "whsec_other");
    expect((await handleWebhook(s.moderator, request)).status).toBe(401);
    expect(s.strapi.row(ARTICLE, documentId, "published")?.title).toBe("Hello");
  });

  test("without the raw body the delivery fails so CalmLens retries it", async () => {
    const s = setup();
    await publishArticle(s, "Hello");
    const { headers, body } = await latestEventRequest(s.client);
    const parsed = JSON.parse(JSON.stringify(body));
    const response = await handleWebhook(s.moderator, { headers, body: parsed });
    expect(response.status).toBe(500);
  });
});

test("external IDs round-trip", () => {
  const entry = { uid: ARTICLE, documentId: "abc", locale: "pt-BR" };
  expect(parseExternalId(externalIdFor(entry, "h1"))).toEqual({ ...entry, hash: "h1" });
  expect(parseExternalId("post-1")).toBeNull();
});

const externalIdOf = (call: { body?: unknown } | undefined) =>
  (call!.body as { externalId: string }).externalId;

const classifiedText = (call: { body?: unknown } | undefined) =>
  (call!.body as { content: { plainText: string } }).content.plainText;

/** The asset of the latest event in the mock's feed. */
const latestAsset = async (client: ReturnType<typeof setup>["client"]) =>
  (await latestEventRequest(client)).event.resource!.id;
