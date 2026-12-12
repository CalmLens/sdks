import { createHmac, timingSafeEqual } from "node:crypto";
import { CalmLensError, type CalmLensServerClient, parseWebhookEvent } from "calmlens/server";
import type { Entity } from "./contentfulApi.js";
import type { ContentfulModerator } from "./moderation.js";

/** How old a Contentful delivery's timestamp may be, as Contentful's own verifier allows. */
const CONTENTFUL_SIGNATURE_TOLERANCE_MS = 30 * 1000;

/**
 * Whether a request carries a valid Contentful request signature for `secret`: the hex
 * HMAC-SHA256 of the method, path, signed headers (`name:value`, sorted, joined by `;`) and raw
 * body, joined by newlines, with a timestamp no more than 30 seconds old.
 */
export const verifyContentfulSignature = (
  request: { method: string; path: string; headers: Headers; body: string },
  secret: string,
  now = Date.now(),
) => {
  const signature = request.headers.get("x-contentful-signature");
  const signedHeaders = request.headers.get("x-contentful-signed-headers");
  const timestamp = Number(request.headers.get("x-contentful-timestamp"));
  if (!secret || !signature || !signedHeaders || !Number.isFinite(timestamp)) return false;
  if (now - timestamp > CONTENTFUL_SIGNATURE_TOLERANCE_MS || timestamp - now > 5000) return false;
  const names = signedHeaders
    .split(",")
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean);
  if (!names.includes("x-contentful-timestamp")) return false;
  const headers = names
    .sort()
    .map((name) => `${name}:${(request.headers.get(name) ?? "").trim()}`)
    .join(";");
  const expected = createHmac("sha256", secret)
    .update([request.method.toUpperCase(), request.path, headers, request.body].join("\n"))
    .digest();
  const given = Buffer.from(signature, "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
};

export interface HandlerOptions {
  moderator: ContentfulModerator;
  client: CalmLensServerClient;
  /** The space's webhook signing secret. */
  contentfulSigningSecret: string;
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
 * - `POST /contentful/webhook`: the Contentful webhook for published entries and assets, which
 *   starts moderation.
 * - `POST /calmlens/webhook`: CalmLens's webhooks, which apply later decisions.
 */
export const createHandler = (options: HandlerOptions) => {
  const background =
    options.background ??
    ((work: Promise<unknown>) => {
      work.catch((error) =>
        options.moderator.log.error(`calmlens-contentful: ${(error as Error).message}`),
      );
    });

  const contentfulWebhook = async (request: Request) => {
    const body = await request.text();
    const url = new URL(request.url);
    if (
      !verifyContentfulSignature(
        {
          method: request.method,
          path: `${url.pathname}${url.search}`,
          headers: request.headers,
          body,
        },
        options.contentfulSigningSecret,
      )
    )
      return json(401, { ok: false, error: "invalid signature" });
    let entity: Entity;
    try {
      entity = JSON.parse(body);
    } catch {
      return json(400, { ok: false, error: "invalid body" });
    }
    const topic = request.headers.get("x-contentful-topic") ?? "";
    if (
      !/\.(Entry|Asset)\.publish$/.test(topic) ||
      typeof entity?.sys?.id !== "string" ||
      !entity.fields
    )
      return json(200, { ok: true, result: "none" });
    background(options.moderator.moderate(entity));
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
    if (pathname === "/contentful/webhook") return contentfulWebhook(request);
    if (pathname === "/calmlens/webhook") return calmLensWebhook(request);
    return json(404, { ok: false, error: "not found" });
  };
};
