import { describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { createWebhookHeaders, toWebhookEventPayload } from "calmlens/testing";
import { createHandler, verifyContentfulSignature } from "../src/handler.js";
import { articleFields, latestEvent, setup } from "./FakeContentful.js";

const SIGNING_SECRET = "contentful-signing-secret";
const CALMLENS_SECRET = "whsec_test";
const PATH = "/contentful/webhook";

/** A delivery signed as Contentful signs webhook requests (node-apps-toolkit's signRequest). */
const contentfulRequest = (
  body: unknown,
  {
    secret = SIGNING_SECRET,
    timestamp = Date.now(),
    topic = "ContentManagement.Entry.publish",
  } = {},
) => {
  const raw = JSON.stringify(body);
  const signed: Record<string, string> = {
    "x-contentful-topic": topic,
    "x-contentful-timestamp": String(timestamp),
  };
  signed["x-contentful-signed-headers"] = [
    ...Object.keys(signed),
    "x-contentful-signed-headers",
  ].join(",");
  const canonical = [
    "POST",
    PATH,
    Object.keys(signed)
      .sort()
      .map((name) => `${name}:${signed[name]}`)
      .join(";"),
    raw,
  ].join("\n");
  return new Request(`https://service.test${PATH}`, {
    method: "POST",
    headers: {
      ...signed,
      "x-contentful-signature": createHmac("sha256", secret).update(canonical).digest("hex"),
    },
    body: raw,
  });
};

const handlerSetup = () => {
  const s = setup();
  const work: Promise<unknown>[] = [];
  const handler = createHandler({
    moderator: s.moderator,
    client: s.client,
    contentfulSigningSecret: SIGNING_SECRET,
    calmLensWebhookSecret: CALMLENS_SECRET,
    background: (promise) => work.push(promise),
  });
  return { ...s, handler, work };
};

describe("Contentful webhooks", () => {
  test("a signed publish is acknowledged at once and the entry moderated after", async () => {
    const { contentful, handler, work } = handlerSetup();
    const entry = contentful.add("entries", "e1", articleFields("Hello", "Something forbidden."));
    const response = await handler(contentfulRequest(entry));
    expect(response.status).toBe(202);
    await Promise.all(work);
    expect(contentful.get("entries", "e1")?.sys.publishedVersion).toBeUndefined();
  });

  test("a delivery with a wrong or stale signature is refused", async () => {
    const { contentful, handler, work } = handlerSetup();
    const entry = contentful.add("entries", "e1", articleFields("Something forbidden."));
    expect((await handler(contentfulRequest(entry, { secret: "other" }))).status).toBe(401);
    expect(
      (await handler(contentfulRequest(entry, { timestamp: Date.now() - 60_000 }))).status,
    ).toBe(401);
    expect(work).toEqual([]);
  });

  test("other topics are acknowledged without moderating", async () => {
    const { contentful, handler, work } = handlerSetup();
    const entry = contentful.add("entries", "e1", articleFields("Something forbidden."));
    const response = await handler(
      contentfulRequest(entry, { topic: "ContentManagement.Entry.unpublish" }),
    );
    expect(await response.json()).toEqual({ ok: true, result: "none" });
    expect(work).toEqual([]);
  });

  test("the signature covers the exact body and path", () => {
    const headers = new Headers({
      "x-contentful-timestamp": "1000",
      "x-contentful-signed-headers": "x-contentful-timestamp",
    });
    const sign = (path: string, body: string) =>
      createHmac("sha256", "s")
        .update(["POST", path, "x-contentful-timestamp:1000", body].join("\n"))
        .digest("hex");
    headers.set("x-contentful-signature", sign("/a", "{}"));
    expect(
      verifyContentfulSignature({ method: "POST", path: "/a", headers, body: "{}" }, "s", 1000),
    ).toBe(true);
    expect(
      verifyContentfulSignature({ method: "POST", path: "/a", headers, body: "{ }" }, "s", 1000),
    ).toBe(false);
    expect(
      verifyContentfulSignature({ method: "POST", path: "/b", headers, body: "{}" }, "s", 1000),
    ).toBe(false);
  });
});

describe("CalmLens webhooks", () => {
  test("a signed delivery applies the decision", async () => {
    const { contentful, client, handler, work } = handlerSetup();
    const entry = contentful.add("entries", "e1", articleFields("Hello"));
    await handler(contentfulRequest(entry));
    await Promise.all(work);
    const event = await latestEvent(client);
    await client.decide(event.resource!.id, "blocked");
    const raw = JSON.stringify(toWebhookEventPayload(await latestEvent(client)));
    const headers = await createWebhookHeaders({
      secret: CALMLENS_SECRET,
      payload: raw,
      deliveryId: "d1",
    });
    const response = await handler(
      new Request("https://service.test/calmlens/webhook", { method: "POST", headers, body: raw }),
    );
    expect(await response.json()).toEqual({ ok: true, result: "held" });
    expect(contentful.get("entries", "e1")?.sys.publishedVersion).toBeUndefined();
  });
});
