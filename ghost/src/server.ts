import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { CalmLensServerClient } from "calmlens/server";
import { GhostAdminClient } from "./ghostAdmin.js";
import { createHandler } from "./handler.js";
import { MemberIdentityVerifier } from "./members.js";
import { GhostModerator } from "./moderation.js";

/** The settings, from environment variables; see the README. */
export interface Config {
  ghostAdminUrl: string;
  ghostAdminApiKey: string;
  ghostWebhookSecret: string;
  calmLensApiKey: string;
  calmLensProjectId: string;
  calmLensWebhookSecret?: string;
  /** The site's public URL, for CalmLens Comments sign-in; defaults to the admin URL. */
  siteUrl: string;
  commentsSiteId?: string;
  ageRestricted: "show" | "hold";
  onError: "show" | "hold";
  images: boolean;
  calmLensBaseUrl?: string;
}

const choice = (value: string | undefined, name: string): "show" | "hold" => {
  if (value === undefined || value === "") return "hold";
  if (value === "show" || value === "hold") return value;
  throw new Error(`calmlens-ghost: ${name} must be show or hold`);
};

export const configFromEnv = (env: Record<string, string | undefined> = process.env): Config => {
  const required = (name: string) => {
    const value = env[name];
    if (!value) throw new Error(`calmlens-ghost: set ${name}`);
    return value;
  };
  const ghostAdminUrl = required("GHOST_ADMIN_URL");
  return {
    ghostAdminUrl,
    ghostAdminApiKey: required("GHOST_ADMIN_API_KEY"),
    ghostWebhookSecret: required("GHOST_WEBHOOK_SECRET"),
    calmLensApiKey: required("CALMLENS_API_KEY"),
    calmLensProjectId: required("CALMLENS_PROJECT_ID"),
    calmLensWebhookSecret: env.CALMLENS_WEBHOOK_SECRET || undefined,
    siteUrl: env.GHOST_SITE_URL || ghostAdminUrl,
    commentsSiteId: env.CALMLENS_COMMENTS_SITE_ID || undefined,
    ageRestricted: choice(env.CALMLENS_AGE_RESTRICTED, "CALMLENS_AGE_RESTRICTED"),
    onError: choice(env.CALMLENS_ON_ERROR, "CALMLENS_ON_ERROR"),
    images: env.CALMLENS_MODERATE_IMAGES !== "false",
    calmLensBaseUrl: env.CALMLENS_BASE_URL || undefined,
  };
};

/** The fetch handler for a configuration. */
export const handlerFor = (config: Config) => {
  const ghost = new GhostAdminClient(config.ghostAdminUrl, config.ghostAdminApiKey);
  const client = new CalmLensServerClient({
    apiKey: config.calmLensApiKey,
    projectId: config.calmLensProjectId,
    ...(config.calmLensBaseUrl ? { baseUrl: config.calmLensBaseUrl } : {}),
  });
  const moderator = new GhostModerator(ghost, client, {
    ageRestricted: config.ageRestricted,
    onError: config.onError,
    images: config.images,
  });
  return createHandler({
    moderator,
    client,
    ghostWebhookSecret: config.ghostWebhookSecret,
    calmLensWebhookSecret: config.calmLensWebhookSecret,
    comments: config.commentsSiteId
      ? {
          siteId: config.commentsSiteId,
          siteUrl: config.siteUrl,
          members: new MemberIdentityVerifier(config.siteUrl),
        }
      : undefined,
  });
};

const MAX_BODY_BYTES = 5 * 1024 * 1024;

/** Serves a fetch handler with Node's HTTP server. */
export const serve = (handler: (request: Request) => Promise<Response>, port: number) =>
  createServer(async (incoming: IncomingMessage, outgoing: ServerResponse) => {
    try {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of incoming) {
        size += (chunk as Buffer).length;
        if (size > MAX_BODY_BYTES) {
          outgoing.writeHead(413).end();
          return;
        }
        chunks.push(chunk as Buffer);
      }
      const headers = new Headers();
      for (const [name, value] of Object.entries(incoming.headers))
        if (typeof value === "string") headers.set(name, value);
        else if (Array.isArray(value)) for (const item of value) headers.append(name, item);
      const method = incoming.method ?? "GET";
      const response = await handler(
        new Request(new URL(incoming.url ?? "/", "http://localhost"), {
          method,
          headers,
          ...(method === "GET" || method === "HEAD" ? {} : { body: Buffer.concat(chunks) }),
        }),
      );
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      console.error(`calmlens-ghost: ${(error as Error).message}`);
      if (!outgoing.headersSent) outgoing.writeHead(500);
      outgoing.end();
    }
  }).listen(port);

/** The Ghost events that start moderation: publishing, and editing what's published. */
export const GHOST_EVENTS = [
  "post.published",
  "post.published.edited",
  "page.published",
  "page.published.edited",
] as const;

/** Creates the Ghost webhooks that send those events to `publicUrl`. */
export const setupWebhooks = async (config: Config, publicUrl: string) => {
  const ghost = new GhostAdminClient(config.ghostAdminUrl, config.ghostAdminApiKey);
  const target = `${publicUrl.replace(/\/+$/, "")}/ghost/webhook`;
  for (const event of GHOST_EVENTS)
    await ghost.createWebhook({
      event,
      target_url: target,
      secret: config.ghostWebhookSecret,
      name: `CalmLens: ${event}`,
    });
  return target;
};
