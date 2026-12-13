import { CalmLensError, isTestWebhookEvent, parseWebhookEvent } from "calmlens/server";
import type { Moderator } from "./moderation";

/** The raw body koa-body keeps when Strapi's body middleware has `includeUnparsed: true`. */
export const UNPARSED_BODY = Symbol.for("unparsedBody");

export interface WebhookRequest {
  headers: Record<string, string | string[] | undefined>;
  body: unknown;
}

export interface WebhookResponse {
  status: number;
  body: { ok: boolean; result?: string; error?: string };
}

/**
 * Handles a CalmLens webhook delivery: verifies its signature against the raw body, reads the
 * asset it's about and applies the asset's current decision to the entry it moderated. Events
 * about assets this plugin didn't create are acknowledged and ignored.
 */
export const handleWebhook = async (
  moderator: Moderator,
  request: WebhookRequest,
): Promise<WebhookResponse> => {
  const secret = moderator.config.webhookSecret;
  if (!secret) return { status: 404, body: { ok: false, error: "webhooks are not configured" } };
  const raw =
    request.body && typeof request.body === "object"
      ? (request.body as Record<symbol, unknown>)[UNPARSED_BODY]
      : undefined;
  if (typeof raw !== "string") {
    moderator.strapi.log.error(
      "calmlens: the webhook needs the raw request body; set includeUnparsed: true on strapi::body in config/middlewares",
    );
    return { status: 500, body: { ok: false, error: "raw body unavailable" } };
  }
  let event: Awaited<ReturnType<typeof parseWebhookEvent>>;
  try {
    event = await parseWebhookEvent({ payload: raw, headers: request.headers, secret });
  } catch {
    return { status: 401, body: { ok: false, error: "invalid signature" } };
  }
  if (isTestWebhookEvent(event)) return { status: 200, body: { ok: true, result: "test" } };
  let asset: Awaited<ReturnType<typeof moderator.client.events.retrieveAsset>>;
  try {
    asset = await moderator.client.events.retrieveAsset(event);
  } catch (error) {
    // The asset was deleted since: there's nothing left to apply.
    if (CalmLensError.isCalmLensError(error) && error.code === "asset/not-found")
      return { status: 200, body: { ok: true, result: "none" } };
    throw error;
  }
  const result = asset ? await moderator.apply(asset) : "none";
  return { status: 200, body: { ok: true, result } };
};
