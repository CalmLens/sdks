import { describe, expect, test } from "bun:test";
import { createHmac, createSign, generateKeyPairSync } from "node:crypto";
import { createWebhookHeaders, toWebhookEventPayload } from "calmlens/testing";
import type { Fetch } from "../src/ghostAdmin.js";
import { createHandler, verifyGhostSignature } from "../src/handler.js";
import { MemberIdentityVerifier } from "../src/members.js";
import { latestEvent, setup } from "./FakeGhost.js";

const GHOST_SECRET = "ghost-secret";
const CALMLENS_SECRET = "whsec_test";
const SITE = "https://blog.test";

const ghostRequest = (body: unknown, secret = GHOST_SECRET, timestamp = Date.now()) => {
  const raw = JSON.stringify(body);
  const signature = createHmac("sha256", secret).update(`${raw}${timestamp}`).digest("hex");
  return new Request("https://service.test/ghost/webhook", {
    method: "POST",
    headers: { "x-ghost-signature": `sha256=${signature}, t=${timestamp}` },
    body: raw,
  });
};

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwks = {
  keys: [{ ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS512", use: "sig" }],
};
const fetchJwks: Fetch = async (url) =>
  String(url) === `${SITE}/members/.well-known/jwks.json`
    ? Response.json(jwks)
    : new Response("", { status: 404 });

/** A member identity token, as Ghost's `/members/api/session` signs it. */
const identityToken = (claims: Record<string, unknown>, kid = "k1") => {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const unsigned = `${part({ alg: "RS512", typ: "JWT", kid })}.${part(claims)}`;
  const signature = createSign("RSA-SHA512")
    .update(unsigned)
    .sign(privateKey)
    .toString("base64url");
  return `${unsigned}.${signature}`;
};
const validClaims = () => ({
  sub: "ada@example.com",
  iss: `${SITE}/members/api/`,
  exp: Math.floor(Date.now() / 1000) + 600,
});

const handlerSetup = () => {
  const s = setup();
  const work: Promise<unknown>[] = [];
  const handler = createHandler({
    moderator: s.moderator,
    client: s.client,
    ghostWebhookSecret: GHOST_SECRET,
    calmLensWebhookSecret: CALMLENS_SECRET,
    comments: {
      siteUrl: SITE,
      members: new MemberIdentityVerifier(SITE, fetchJwks),
    },
    background: (promise) => work.push(promise),
  });
  return { ...s, handler, work };
};

describe("Ghost webhooks", () => {
  test("a signed delivery is acknowledged at once and the post moderated after", async () => {
    const { ghost, handler, work } = handlerSetup();
    ghost.add("posts", { id: "p1", title: "forbidden" });
    const response = await handler(ghostRequest({ post: { current: { id: "p1" }, previous: {} } }));
    expect(response.status).toBe(202);
    await Promise.all(work);
    expect(ghost.posts.get("p1")?.status).toBe("draft");
  });

  test("a delivery with a wrong or stale signature is refused", async () => {
    const { ghost, handler, work } = handlerSetup();
    ghost.add("posts", { id: "p1", title: "forbidden" });
    const body = { post: { current: { id: "p1" } } };
    expect((await handler(ghostRequest(body, "other"))).status).toBe(401);
    expect(
      (await handler(ghostRequest(body, GHOST_SECRET, Date.now() - 10 * 60 * 1000))).status,
    ).toBe(401);
    expect(work).toEqual([]);
  });

  test("the signature covers the exact body", () => {
    const now = 1_000_000;
    const header = `sha256=${createHmac("sha256", "s").update(`{"a":1}${now}`).digest("hex")}, t=${now}`;
    expect(verifyGhostSignature('{"a":1}', header, "s", now)).toBe(true);
    expect(verifyGhostSignature('{"a":2}', header, "s", now)).toBe(false);
  });
});

describe("CalmLens webhooks", () => {
  test("a signed delivery applies the decision", async () => {
    const { ghost, client, handler, work } = handlerSetup();
    ghost.add("posts", { id: "p1", title: "Hello" });
    await handler(ghostRequest({ post: { current: { id: "p1" } } }));
    await Promise.all(work);
    const event = await latestEvent(client);
    await client.decide(event.resource!.id, "blocked");
    const decision = await latestEvent(client);
    const raw = JSON.stringify(toWebhookEventPayload(decision));
    const headers = await createWebhookHeaders({
      secret: CALMLENS_SECRET,
      payload: raw,
      deliveryId: "d1",
    });
    const response = await handler(
      new Request("https://service.test/calmlens/webhook", { method: "POST", headers, body: raw }),
    );
    expect(await response.json()).toEqual({ ok: true, result: "held" });
    expect(ghost.posts.get("p1")?.status).toBe("draft");
  });
});

describe("CalmLens Comments sign-in", () => {
  const tokenRequest = (identity: unknown) =>
    new Request("https://service.test/comments/token", {
      method: "POST",
      body: JSON.stringify({ identity }),
    });

  test("a member's identity token becomes an author token for their Ghost membership", async () => {
    const { handler } = handlerSetup();
    const response = await handler(tokenRequest(identityToken(validClaims())));
    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe(SITE);
    const { token } = (await response.json()) as { token: string };
    const claims = JSON.parse(Buffer.from(token.slice(5).split(".")[0]!, "base64url").toString());
    expect(claims).toMatchObject({
      p: "proj_abc",
      a: {
        u: "ghost-member-9b0e-uuid",
        n: "Ada",
        m: "ada@example.com",
      },
    });
  });

  test.each([
    ["an expired token", identityToken({ ...validClaims(), exp: 1 })],
    [
      "another site's token",
      identityToken({ ...validClaims(), iss: "https://other.test/members/api/" }),
    ],
    ["an unknown key", identityToken(validClaims(), "k2")],
    ["a tampered token", `${identityToken(validClaims()).slice(0, -4)}AAAA`],
    ["a non-member", identityToken({ ...validClaims(), sub: "eve@example.com" })],
    ["no token", undefined],
  ])("%s is refused", async (_name, identity) => {
    const { handler } = handlerSetup();
    expect((await handler(tokenRequest(identity))).status).toBe(401);
  });
});
