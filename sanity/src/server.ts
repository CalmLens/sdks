import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { CalmLensServerClient } from "calmlens/server";
import { createHandler } from "./handler.js";
import { SanityModerator } from "./moderation.js";
import { SanityApi } from "./sanityApi.js";

/** The settings, from environment variables; see the README. */
export interface Config {
  sanityProjectId: string;
  sanityDataset: string;
  sanityToken: string;
  sanityWebhookSecret: string;
  calmLensApiKey: string;
  calmLensProjectId: string;
  calmLensWebhookSecret?: string;
  ageRestricted: "show" | "hold";
  onError: "show" | "hold";
  images: boolean;
  fields?: string[];
  calmLensBaseUrl?: string;
}

const choice = (value: string | undefined, name: string): "show" | "hold" => {
  if (value === undefined || value === "") return "hold";
  if (value === "show" || value === "hold") return value;
  throw new Error(`calmlens-sanity: ${name} must be show or hold`);
};

export const configFromEnv = (env: Record<string, string | undefined> = process.env): Config => {
  const required = (name: string) => {
    const value = env[name];
    if (!value) throw new Error(`calmlens-sanity: set ${name}`);
    return value;
  };
  const fields = env.CALMLENS_FIELDS?.split(",")
    .map((field) => field.trim())
    .filter(Boolean);
  return {
    sanityProjectId: required("SANITY_PROJECT_ID"),
    sanityDataset: required("SANITY_DATASET"),
    sanityToken: required("SANITY_TOKEN"),
    sanityWebhookSecret: required("SANITY_WEBHOOK_SECRET"),
    calmLensApiKey: required("CALMLENS_API_KEY"),
    calmLensProjectId: required("CALMLENS_PROJECT_ID"),
    calmLensWebhookSecret: env.CALMLENS_WEBHOOK_SECRET || undefined,
    ageRestricted: choice(env.CALMLENS_AGE_RESTRICTED, "CALMLENS_AGE_RESTRICTED"),
    onError: choice(env.CALMLENS_ON_ERROR, "CALMLENS_ON_ERROR"),
    images: env.CALMLENS_MODERATE_IMAGES !== "false",
    ...(fields?.length ? { fields } : {}),
    calmLensBaseUrl: env.CALMLENS_BASE_URL || undefined,
  };
};

/** The fetch handler for a configuration. */
export const handlerFor = (config: Config) => {
  const sanity = new SanityApi(config.sanityProjectId, config.sanityDataset, config.sanityToken);
  const client = new CalmLensServerClient({
    apiKey: config.calmLensApiKey,
    projectId: config.calmLensProjectId,
    ...(config.calmLensBaseUrl ? { baseUrl: config.calmLensBaseUrl } : {}),
  });
  const moderator = new SanityModerator(sanity, client, {
    ageRestricted: config.ageRestricted,
    onError: config.onError,
    images: config.images,
    ...(config.fields ? { fields: config.fields } : {}),
  });
  return createHandler({
    moderator,
    client,
    sanityWebhookSecret: config.sanityWebhookSecret,
    calmLensWebhookSecret: config.calmLensWebhookSecret,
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
      console.error(`calmlens-sanity: ${(error as Error).message}`);
      if (!outgoing.headersSent) outgoing.writeHead(500);
      outgoing.end();
    }
  }).listen(port);
