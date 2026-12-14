import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { createWebhookHeaders, toWebhookEventPayload } from "calmlens/testing";
import { createHandler, verifyCloudinarySignature } from "../src/handler.js";
import { configFromEnv, parseCloudinaryUrl } from "../src/server.js";
import { API_SECRET, latestEvent, SAMPLE_IMAGE_URL, setup } from "./FakeCloudinary.js";

const CALMLENS_SECRET = "whsec_test";
const PATH = "/cloudinary/webhook";

const cloudinaryRequest = (
  body: unknown,
  {
    secret = API_SECRET,
    timestamp = Math.floor(Date.now() / 1000),
    algorithm = "sha256" as "sha1" | "sha256",
  } = {},
) => {
  const raw = JSON.stringify(body);
  const signature = createHash(algorithm).update(`${raw}${timestamp}${secret}`).digest("hex");
  return new Request(`https://service.test${PATH}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-cld-timestamp": String(timestamp),
      "x-cld-signature": signature,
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
    cloudinaryWebhookSecret: API_SECRET,
    calmLensWebhookSecret: CALMLENS_SECRET,
    background: (promise) => work.push(promise),
  });
  return { ...s, handler, work };
};

describe("Cloudinary webhooks", () => {
  test("a signed upload is acknowledged at once and a blocked asset is held after", async () => {
    const { cloudinary, client, handler, work } = handlerSetup();
    client.serveUrl(SAMPLE_IMAGE_URL, { content: "forbidden pixels", type: "image/jpeg" });
    const resource = cloudinary.add("folder/sample.jpg", { url: SAMPLE_IMAGE_URL });
    const response = await handler(cloudinaryRequest(cloudinary.webhookFor(resource)));
    expect(response.status).toBe(202);
    await Promise.all(work);
    expect(cloudinary.get("folder/sample.jpg")?.moderation_status).toBe("rejected");
    expect(cloudinary.get("folder/sample.jpg")?.tags).toEqual(["calmlens_held"]);
  });

  test("SHA-1 and SHA-256 signatures verify against exact raw body and timestamp", () => {
    const now = 1_700_000_000_000;
    const timestamp = String(Math.floor(now / 1000));
    const body = '{"notification_type":"upload"}';
    for (const algorithm of ["sha1", "sha256"] as const) {
      const sig = createHash(algorithm).update(`${body}${timestamp}${API_SECRET}`).digest("hex");
      const headers = new Headers({ "x-cld-timestamp": timestamp, "x-cld-signature": sig });
      expect(verifyCloudinarySignature(body, headers, API_SECRET, now)).toBe(true);
      expect(verifyCloudinarySignature(`${body} `, headers, API_SECRET, now)).toBe(false);
    }
  });

  test("a delivery with a wrong or stale signature is refused", async () => {
    const { cloudinary, client, handler, work } = handlerSetup();
    client.serveUrl(SAMPLE_IMAGE_URL, { content: "forbidden pixels", type: "image/jpeg" });
    const resource = cloudinary.add("folder/sample.jpg", { url: SAMPLE_IMAGE_URL });
    const payload = cloudinary.webhookFor(resource);
    expect((await handler(cloudinaryRequest(payload, { secret: "wrong" }))).status).toBe(401);
    expect(
      (
        await handler(
          cloudinaryRequest(payload, { timestamp: Math.floor(Date.now() / 1000) - 8000 }),
        )
      ).status,
    ).toBe(401);
    expect(work).toEqual([]);
  });

  test("non-upload notification types are acknowledged without moderating", async () => {
    const { cloudinary, handler, work } = handlerSetup();
    const resource = cloudinary.add("folder/sample.jpg", { url: SAMPLE_IMAGE_URL });
    const response = await handler(
      cloudinaryRequest({
        ...cloudinary.webhookFor(resource),
        notification_type: "moderation",
      }),
    );
    expect(await response.json()).toEqual({ ok: true, result: "none" });
    expect(work).toEqual([]);
  });
});

describe("CalmLens webhooks", () => {
  test("a signed delivery applies later human-review decisions", async () => {
    const { cloudinary, client, handler, work } = handlerSetup();
    client.serveUrl(SAMPLE_IMAGE_URL, { content: "clean pixels", type: "image/jpeg" });
    const resource = cloudinary.add("folder/sample.jpg", { url: SAMPLE_IMAGE_URL });
    await handler(cloudinaryRequest(cloudinary.webhookFor(resource)));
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
    expect(cloudinary.get("folder/sample.jpg")?.moderation_status).toBe("rejected");
    expect(cloudinary.get("folder/sample.jpg")?.tags).toEqual(["calmlens_held"]);
  });
});

describe("CLOUDINARY_URL configuration", () => {
  test("parses bare and prefixed URLs and loads configFromEnv", () => {
    expect(parseCloudinaryUrl("cloudinary://key%3A1:sec%402@demo-cloud")).toEqual({
      cloudName: "demo-cloud",
      apiKey: "key:1",
      apiSecret: "sec@2",
    });
    expect(parseCloudinaryUrl('CLOUDINARY_URL="cloudinary://k1:s2@demo_cloud"')).toEqual({
      cloudName: "demo_cloud",
      apiKey: "k1",
      apiSecret: "s2",
    });
    expect(parseCloudinaryUrl("https://example.com")).toBeNull();

    const cfg = configFromEnv({
      CLOUDINARY_URL: "CLOUDINARY_URL=cloudinary://k1:s2@demo-cloud",
      CALMLENS_API_KEY: "cl_live_1",
      CALMLENS_PROJECT_ID: "proj_1",
    });
    expect(cfg.cloudinaryCloudName).toBe("demo-cloud");
    expect(cfg.cloudinaryApiKey).toBe("k1");
    expect(cfg.cloudinaryApiSecret).toBe("s2");
    expect(cfg.cloudinaryWebhookSecret).toBe("s2");

    expect(() =>
      configFromEnv({
        CLOUDINARY_URL: "not-a-cloudinary-url",
        CALMLENS_API_KEY: "cl_live_1",
        CALMLENS_PROJECT_ID: "proj_1",
      }),
    ).toThrow(/invalid CLOUDINARY_URL/);
  });
});
