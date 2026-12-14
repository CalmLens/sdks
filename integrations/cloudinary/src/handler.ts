import { createHash, timingSafeEqual } from "node:crypto";
import { CalmLensError, type CalmLensServerClient, parseWebhookEvent } from "calmlens/server";
import type { CloudinaryUploadWebhook } from "./cloudinaryApi.js";
import type { CloudinaryModerator } from "./moderation.js";

/** Default replay window (2 hours), matching Cloudinary's `verifyNotificationSignature`. */
const CLOUDINARY_SIGNATURE_TOLERANCE_SECONDS = 7200;
const FUTURE_SKEW_SECONDS = 300;

/**
 * Verifies a Cloudinary notification webhook signature:
 * SHA-1 (40 hex chars) or SHA-256 (64 hex chars) of `<rawBody><x-cld-timestamp><apiSecret>`,
 * compared in constant time with a timestamp within the tolerance window.
 */
export const verifyCloudinarySignature = (
  body: string,
  headers: Headers,
  apiSecret: string,
  now = Date.now(),
  toleranceSeconds = CLOUDINARY_SIGNATURE_TOLERANCE_SECONDS,
) => {
  const signature = headers.get("x-cld-signature")?.trim();
  const timestampHeader = headers.get("x-cld-timestamp")?.trim();
  if (!apiSecret || !signature || !timestampHeader) return false;
  const timestamp = Number(timestampHeader);
  if (!Number.isFinite(timestamp)) return false;
  const nowSeconds = Math.floor(now / 1000);
  if (nowSeconds - timestamp > toleranceSeconds || timestamp - nowSeconds > FUTURE_SKEW_SECONDS)
    return false;
  if (!/^[0-9a-f]+$/i.test(signature)) return false;
  const algorithm = signature.length === 40 ? "sha1" : signature.length === 64 ? "sha256" : null;
  if (!algorithm) return false;
  const expected = createHash(algorithm).update(`${body}${timestampHeader}${apiSecret}`).digest();
  const given = Buffer.from(signature, "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
};

export interface HandlerOptions {
  moderator: CloudinaryModerator;
  client: CalmLensServerClient;
  /** The Cloudinary API secret (or dedicated webhook signing secret) used to verify notifications. */
  cloudinaryWebhookSecret: string;
  /** The signing secret of the CalmLens webhook connector. */
  calmLensWebhookSecret?: string;
  /**
   * Runs moderation after the response, so a slow video never times a delivery out. Defaults to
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
 * - `POST /cloudinary/webhook`: Cloudinary's upload notification webhook, which starts moderation.
 * - `POST /calmlens/webhook`: CalmLens's webhooks, which apply later decisions.
 */
export const createHandler = (options: HandlerOptions) => {
  const background =
    options.background ??
    ((work: Promise<unknown>) => {
      work.catch((error) =>
        options.moderator.log.error(`calmlens-cloudinary: ${(error as Error).message}`),
      );
    });

  const cloudinaryWebhook = async (request: Request) => {
    const body = await request.text();
    if (!verifyCloudinarySignature(body, request.headers, options.cloudinaryWebhookSecret))
      return json(401, { ok: false, error: "invalid signature" });
    let payload: CloudinaryUploadWebhook;
    try {
      payload = JSON.parse(body);
    } catch {
      return json(400, { ok: false, error: "invalid body" });
    }
    if (
      (payload.notification_type && payload.notification_type !== "upload") ||
      typeof payload.public_id !== "string" ||
      !payload.public_id ||
      typeof payload.resource_type !== "string" ||
      (!payload.secure_url && !payload.url)
    )
      return json(200, { ok: true, result: "none" });
    background(options.moderator.moderate(payload));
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
    if (pathname === "/cloudinary/webhook") return cloudinaryWebhook(request);
    if (pathname === "/calmlens/webhook") return calmLensWebhook(request);
    return json(404, { ok: false, error: "not found" });
  };
};
