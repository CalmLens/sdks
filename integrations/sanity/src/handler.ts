import { createHmac, timingSafeEqual } from "node:crypto";
import { CalmLensError, type CalmLensServerClient, parseWebhookEvent } from "calmlens/server";
import type { SanityModerator } from "./moderation.js";

/** How old a Sanity delivery's timestamp may be. */
const SANITY_SIGNATURE_TOLERANCE_MS = 5 * 60 * 1000;

/**
 * Whether `header` (Sanity's `sanity-webhook-signature`: `t=<milliseconds>,v1=<signature>`) signs
 * `body` with `secret`: the unpadded base64url HMAC-SHA256 of the timestamp, a dot and the raw body.
 */
export const verifySanitySignature = (
  body: string,
  header: string | null,
  secret: string,
  now = Date.now(),
) => {
  if (!header || !secret) return false;
  const match = /^t=(\d+)[, ]+v1=([A-Za-z0-9_-]+)$/.exec(header.trim());
  if (!match) return false;
  const [, timestamp, signature] = match as unknown as [string, string, string];
  if (Math.abs(now - Number(timestamp)) > SANITY_SIGNATURE_TOLERANCE_MS) return false;
  const expected = createHmac("sha256", secret).update(`${timestamp}.${body}`).digest();
  const given = Buffer.from(signature, "base64url");
  return given.length === expected.length && timingSafeEqual(given, expected);
};

export interface HandlerOptions {
  moderator: SanityModerator;
  client: CalmLensServerClient;
  /** The secret the Sanity webhook was created with. */
  sanityWebhookSecret: string;
  /** The signing secret of the CalmLens webhook connector. */
  calmLensWebhookSecret?: string;
  /**
   * Runs moderation after the response, so a slow image never times a delivery out. Defaults to
   * starting it without waiting; pass a platform's `waitUntil` where there is one.
   */
  background?: (work: Promise<unknown>) => void;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

/**
 * The integration's HTTP endpoints, as a fetch handler:
 * - `POST /sanity/webhook`: the Sanity webhook for published documents, which starts moderation.
 * - `POST /calmlens/webhook`: CalmLens's webhooks, which apply later decisions.
 */
export const createHandler = (options: HandlerOptions) => {
  const background =
    options.background ??
    ((work: Promise<unknown>) => {
      work.catch((error) =>
        options.moderator.log.error(`calmlens-sanity: ${(error as Error).message}`),
      );
    });

  const sanityWebhook = async (request: Request) => {
    const body = await request.text();
    if (
      !verifySanitySignature(
        body,
        request.headers.get("sanity-webhook-signature"),
        options.sanityWebhookSecret,
      )
    )
      return json(401, { ok: false, error: "invalid signature" });
    let id: unknown;
    try {
      id = (JSON.parse(body) as { _id?: unknown })._id;
    } catch {
      return json(400, { ok: false, error: "invalid body" });
    }
    if (typeof id !== "string") return json(200, { ok: true, result: "none" });
    background(options.moderator.moderateDocument(id));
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

  return async (request: Request): Promise<Response> => {
    const { pathname } = new URL(request.url);
    if (request.method !== "POST") return json(405, { ok: false, error: "method not allowed" });
    if (pathname === "/sanity/webhook") return sanityWebhook(request);
    if (pathname === "/calmlens/webhook") return calmLensWebhook(request);
    return json(404, { ok: false, error: "not found" });
  };
};
