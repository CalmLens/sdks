import { createHmac, timingSafeEqual } from "node:crypto";
import { CalmLensError, type CalmLensServerClient, parseWebhookEvent } from "calmlens/server";
import type { GhostResource } from "./ghostAdmin.js";
import type { MemberIdentityVerifier } from "./members.js";
import type { GhostModerator } from "./moderation.js";

/** How old a Ghost delivery's timestamp may be. */
const GHOST_SIGNATURE_TOLERANCE_MS = 5 * 60 * 1000;

/**
 * Whether `header` (Ghost's `X-Ghost-Signature`: `sha256=<hex>, t=<milliseconds>`) signs `body`
 * with `secret`: the hex HMAC-SHA256 of the raw body followed by the timestamp.
 */
export const verifyGhostSignature = (
  body: string,
  header: string | null,
  secret: string,
  now = Date.now(),
) => {
  if (!header || !secret) return false;
  const signature = /sha256=([0-9a-f]+)/i.exec(header)?.[1];
  const timestamp = /\bt=(\d+)/.exec(header)?.[1];
  if (!signature || !timestamp || Math.abs(now - Number(timestamp)) > GHOST_SIGNATURE_TOLERANCE_MS)
    return false;
  const expected = createHmac("sha256", secret).update(`${body}${timestamp}`).digest();
  const given = Buffer.from(signature, "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
};

export interface HandlerOptions {
  moderator: GhostModerator;
  client: CalmLensServerClient;
  /** The secret the Ghost webhooks were created with. */
  ghostWebhookSecret: string;
  /** The signing secret of the CalmLens webhook connector. */
  calmLensWebhookSecret?: string;
  /** For CalmLens Comments: the site ID, and the verifier of Ghost member identity tokens. */
  comments?: { siteId: string; members: MemberIdentityVerifier; siteUrl: string };
  /**
   * Runs work after the response, as Ghost gives a webhook two seconds and never retries it.
   * Defaults to starting it without waiting; pass a platform's `waitUntil` where there is one.
   */
  background?: (work: Promise<unknown>) => void;
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });

/** The commenter ID of a Ghost member, which their comments in CalmLens keep. */
export const memberCommenterId = (uuid: string) => `ghost-member-${uuid}`;

/**
 * The integration's HTTP endpoints, as a fetch handler:
 * - `POST /ghost/webhook`: Ghost's post and page webhooks, which start moderation.
 * - `POST /calmlens/webhook`: CalmLens's webhooks, which apply later decisions.
 * - `POST /comments/token`: swaps a Ghost member's identity token for a CalmLens Comments token.
 */
export const createHandler = (options: HandlerOptions) => {
  const background =
    options.background ??
    ((work: Promise<unknown>) => {
      work.catch((error) =>
        options.moderator.log.error(`calmlens-ghost: ${(error as Error).message}`),
      );
    });
  const cors: Record<string, string> = options.comments
    ? {
        "access-control-allow-origin": new URL(options.comments.siteUrl).origin,
        "access-control-allow-methods": "POST",
        "access-control-allow-headers": "content-type",
        vary: "origin",
      }
    : {};

  const ghostWebhook = async (request: Request) => {
    const body = await request.text();
    if (
      !verifyGhostSignature(
        body,
        request.headers.get("x-ghost-signature"),
        options.ghostWebhookSecret,
      )
    )
      return json(401, { ok: false, error: "invalid signature" });
    let payload: Record<string, { current?: { id?: unknown } }>;
    try {
      payload = JSON.parse(body);
    } catch {
      return json(400, { ok: false, error: "invalid body" });
    }
    const resource: GhostResource | null = payload.post ? "posts" : payload.page ? "pages" : null;
    const id = resource && payload[resource === "posts" ? "post" : "page"]?.current?.id;
    if (!resource || typeof id !== "string") return json(200, { ok: true, result: "none" });
    background(options.moderator.moderatePost(resource, id));
    return json(202, { ok: true, result: "queued" });
  };

  const calmLensWebhook = async (request: Request) => {
    const secret = options.calmLensWebhookSecret;
    if (!secret) return json(404, { ok: false, error: "webhooks are not configured" });
    const body = await request.text();
    let event: Awaited<ReturnType<typeof parseWebhookEvent>>;
    try {
      event = await parseWebhookEvent({ payload: body, headers: request.headers, secret });
    } catch {
      return json(401, { ok: false, error: "invalid signature" });
    }
    let asset: Awaited<ReturnType<typeof options.client.events.retrieveAsset>>;
    try {
      asset = await options.client.events.retrieveAsset(event);
    } catch (error) {
      if (CalmLensError.isCalmLensError(error) && error.code === "asset/not-found")
        return json(200, { ok: true, result: "none" });
      throw error;
    }
    return json(200, { ok: true, result: asset ? await options.moderator.apply(asset) : "none" });
  };

  const commentsToken = async (request: Request) => {
    const comments = options.comments;
    if (!comments) return json(404, { ok: false, error: "comments are not configured" });
    let identity: unknown;
    try {
      identity = ((await request.json()) as { identity?: unknown }).identity;
    } catch {
      return json(400, { ok: false, error: "invalid body" }, cors);
    }
    const member = typeof identity === "string" ? await comments.members.verify(identity) : null;
    if (!member) return json(401, { ok: false, error: "not signed in" }, cors);
    const profile = await options.moderator.ghost.findMemberByEmail(member.email);
    if (!profile) return json(401, { ok: false, error: "not a member" }, cors);
    const { token, expiresAt } = await options.client.commenterTokens.sign({
      siteId: comments.siteId,
      user: {
        id: memberCommenterId(profile.uuid),
        name: (profile.name?.trim() || profile.email.split("@")[0] || "Member").slice(0, 80),
        email: profile.email,
      },
      expiresInSeconds: 600,
    });
    return json(200, { ok: true, token, expiresAt }, { ...cors, "cache-control": "no-store" });
  };

  return async (request: Request): Promise<Response> => {
    const { pathname } = new URL(request.url);
    if (request.method === "OPTIONS" && pathname === "/comments/token")
      return new Response(null, { status: 204, headers: cors });
    if (request.method !== "POST") return json(405, { ok: false, error: "method not allowed" });
    if (pathname === "/ghost/webhook") return ghostWebhook(request);
    if (pathname === "/calmlens/webhook") return calmLensWebhook(request);
    if (pathname === "/comments/token") return commentsToken(request);
    return json(404, { ok: false, error: "not found" });
  };
};
