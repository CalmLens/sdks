import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { CalmLensServerClient } from "calmlens/server";
import { ContentfulApi } from "./contentfulApi.js";
import { createHandler } from "./handler.js";
import { ContentfulModerator } from "./moderation.js";

/** The settings, from environment variables; see the README. */
export interface Config {
  contentfulSpaceId: string;
  contentfulEnvironmentId: string;
  contentfulManagementToken: string;
  contentfulSigningSecret: string;
  calmLensApiKey: string;
  calmLensProjectId: string;
  calmLensWebhookSecret?: string;
  ageRestricted: "show" | "hold";
  onError: "show" | "hold";
  files: boolean;
  fields?: string[];
  calmLensBaseUrl?: string;
}

const choice = (value: string | undefined, name: string): "show" | "hold" => {
  if (value === undefined || value === "") return "hold";
  if (value === "show" || value === "hold") return value;
  throw new Error(`calmlens-contentful: ${name} must be show or hold`);
};

export const configFromEnv = (env: Record<string, string | undefined> = process.env): Config => {
  const required = (name: string) => {
    const value = env[name];
    if (!value) throw new Error(`calmlens-contentful: set ${name}`);
    return value;
  };
  const fields = env.CALMLENS_FIELDS?.split(",")
    .map((field) => field.trim())
    .filter(Boolean);
  return {
    contentfulSpaceId: required("CONTENTFUL_SPACE_ID"),
    contentfulEnvironmentId: env.CONTENTFUL_ENVIRONMENT_ID || "master",
    contentfulManagementToken: required("CONTENTFUL_MANAGEMENT_TOKEN"),
    contentfulSigningSecret: required("CONTENTFUL_SIGNING_SECRET"),
    calmLensApiKey: required("CALMLENS_API_KEY"),
    calmLensProjectId: required("CALMLENS_PROJECT_ID"),
    calmLensWebhookSecret: env.CALMLENS_WEBHOOK_SECRET || undefined,
    ageRestricted: choice(env.CALMLENS_AGE_RESTRICTED, "CALMLENS_AGE_RESTRICTED"),
    onError: choice(env.CALMLENS_ON_ERROR, "CALMLENS_ON_ERROR"),
    files: env.CALMLENS_MODERATE_FILES !== "false",
    ...(fields?.length ? { fields } : {}),
    calmLensBaseUrl: env.CALMLENS_BASE_URL || undefined,
  };
};

/** The fetch handler for a configuration. */
export const handlerFor = (config: Config) => {
  const contentful = new ContentfulApi(
    config.contentfulSpaceId,
    config.contentfulEnvironmentId,
    config.contentfulManagementToken,
  );
  const client = new CalmLensServerClient({
    apiKey: config.calmLensApiKey,
    projectId: config.calmLensProjectId,
    ...(config.calmLensBaseUrl ? { baseUrl: config.calmLensBaseUrl } : {}),
  });
  const moderator = new ContentfulModerator(contentful, client, {
    ageRestricted: config.ageRestricted,
    onError: config.onError,
    files: config.files,
    ...(config.fields ? { fields: config.fields } : {}),
  });
  return createHandler({
    moderator,
    client,
    contentfulSigningSecret: config.contentfulSigningSecret,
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
      console.error(`calmlens-contentful: ${(error as Error).message}`);
      if (!outgoing.headersSent) outgoing.writeHead(500);
      outgoing.end();
    }
  }).listen(port);
