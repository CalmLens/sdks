import { describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { createWebhookHeaders, toWebhookEventPayload } from "calmlens/testing";
import { createHandler, verifySanitySignature } from "../src/handler.js";
import { latestEvent, post, setup } from "./FakeSanity.js";

const SANITY_SECRET = "sanity-secret";
const CALMLENS_SECRET = "whsec_test";

/** A delivery signed as Sanity's webhook toolkit signs it. */
const sanityRequest = (body: unknown, secret = SANITY_SECRET, timestamp = Date.now()) => {
  const raw = JSON.stringify(body);
  const signature = createHmac("sha256", secret).update(`${timestamp}.${raw}`).digest("base64url");
  return new Request("https://service.test/sanity/webhook", {
    method: "POST",
    headers: { "sanity-webhook-signature": `t=${timestamp},v1=${signature}` },
    body: raw,
  });
};

const handlerSetup = () => {
  const s = setup();
  const work: Promise<unknown>[] = [];
  const handler = createHandler({
    moderator: s.moderator,
    client: s.client,
    sanityWebhookSecret: SANITY_SECRET,
    calmLensWebhookSecret: CALMLENS_SECRET,
    background: (promise) => work.push(promise),
  });
  return { ...s, handler, work };
};

describe("Sanity webhooks", () => {
  test("a signed delivery is acknowledged at once and the document moderated after", async () => {
    const { sanity, handler, work } = handlerSetup();
    sanity.put(post("p1", "Hello", "Something forbidden."));
    const response = await handler(sanityRequest({ _id: "p1" }));
    expect(response.status).toBe(202);
    await Promise.all(work);
    expect(sanity.documents.has("p1")).toBe(false);
  });

  test("a delivery with a wrong or stale signature is refused", async () => {
    const { handler, work } = handlerSetup();
    expect((await handler(sanityRequest({ _id: "p1" }, "other"))).status).toBe(401);
    expect(
      (await handler(sanityRequest({ _id: "p1" }, SANITY_SECRET, Date.now() - 10 * 60 * 1000)))
        .status,
    ).toBe(401);
    expect(work).toEqual([]);
  });

  test("the signature covers the exact body", () => {
    const now = 1_700_000_000_000;
    const signature = createHmac("sha256", "s").update(`${now}.{"a":1}`).digest("base64url");
    expect(verifySanitySignature('{"a":1}', `t=${now},v1=${signature}`, "s", now)).toBe(true);
    expect(verifySanitySignature('{"a":2}', `t=${now},v1=${signature}`, "s", now)).toBe(false);
  });
});

describe("CalmLens webhooks", () => {
  test("a signed delivery applies the decision", async () => {
    const { sanity, client, handler, work } = handlerSetup();
    sanity.put(post("p1", "Hello"));
    await handler(sanityRequest({ _id: "p1" }));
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
    expect(sanity.documents.has("p1")).toBe(false);
  });

  test("an unsigned delivery is refused", async () => {
    const { handler } = handlerSetup();
    const response = await handler(
      new Request("https://service.test/calmlens/webhook", { method: "POST", body: "{}" }),
    );
    expect(response.status).toBe(401);
  });
});
