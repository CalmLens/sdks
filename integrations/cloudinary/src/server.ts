import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { CalmLensServerClient } from "calmlens/server";
import { CloudinaryApi, isResourceType, type ResourceType } from "./cloudinaryApi.js";
import { createHandler } from "./handler.js";
import { CloudinaryModerator, defaultModerationOptions } from "./moderation.js";

/** The settings, from environment variables; see the README. */
export interface Config {
  cloudinaryCloudName: string;
  cloudinaryApiKey: string;
  cloudinaryApiSecret: string;
  cloudinaryWebhookSecret: string;
  calmLensApiKey: string;
  calmLensProjectId: string;
  calmLensWebhookSecret?: string;
  ageRestricted: "show" | "hold";
  onError: "show" | "hold";
  resourceTypes: ResourceType[];
  heldTag: string;
  restrictAccess: boolean;
  calmLensBaseUrl?: string;
}

const choice = (value: string | undefined, name: string): "show" | "hold" => {
  if (value === undefined || value === "") return "hold";
  if (value === "show" || value === "hold") return value;
  throw new Error(`calmlens-cloudinary: ${name} must be show or hold`);
};

const parseResourceTypes = (raw: string | undefined): ResourceType[] => {
  if (!raw?.trim()) return [...defaultModerationOptions.resourceTypes];
  const types = raw
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  for (const type of types) {
    if (!isResourceType(type))
      throw new Error(`calmlens-cloudinary: invalid CALMLENS_RESOURCE_TYPES value "${type}"`);
  }
  return types as ResourceType[];
};

/**
 * Parses a Cloudinary API environment variable (`cloudinary://<apiKey>:<apiSecret>@<cloudName>`,
 * optionally prefixed with `CLOUDINARY_URL=`) into its three credentials, or null if invalid.
 */
export const parseCloudinaryUrl = (
  raw: string,
): { cloudName: string; apiKey: string; apiSecret: string } | null => {
  const cleaned = raw
    .trim()
    .replace(/^CLOUDINARY_URL=/i, "")
    .trim()
    .replace(/^['"]|['"]$/g, "");
  const match = /^cloudinary:\/\/([^:@/\s]+):([^@/\s]+)@([a-z0-9_-]+)(?:[/?#].*)?$/i.exec(cleaned);
  if (!match) return null;
  try {
    const apiKey = decodeURIComponent(match[1]!);
    const apiSecret = decodeURIComponent(match[2]!);
    const cloudName = match[3]!;
    return apiKey && apiSecret && cloudName ? { cloudName, apiKey, apiSecret } : null;
  } catch {
    return null;
  }
};

export const configFromEnv = (env: Record<string, string | undefined> = process.env): Config => {
  const required = (name: string) => {
    const value = env[name];
    if (!value) throw new Error(`calmlens-cloudinary: set ${name}`);
    return value;
  };
  let parsedUrl: ReturnType<typeof parseCloudinaryUrl> = null;
  if (env.CLOUDINARY_URL) {
    parsedUrl = parseCloudinaryUrl(env.CLOUDINARY_URL);
    if (!parsedUrl) throw new Error("calmlens-cloudinary: invalid CLOUDINARY_URL");
  }
  const cloudinaryCloudName =
    env.CLOUDINARY_CLOUD_NAME || parsedUrl?.cloudName || required("CLOUDINARY_CLOUD_NAME");
  const cloudinaryApiKey =
    env.CLOUDINARY_API_KEY || parsedUrl?.apiKey || required("CLOUDINARY_API_KEY");
  const cloudinaryApiSecret =
    env.CLOUDINARY_API_SECRET || parsedUrl?.apiSecret || required("CLOUDINARY_API_SECRET");
  return {
    cloudinaryCloudName,
    cloudinaryApiKey,
    cloudinaryApiSecret,
    cloudinaryWebhookSecret: env.CLOUDINARY_WEBHOOK_SECRET || cloudinaryApiSecret,
    calmLensApiKey: required("CALMLENS_API_KEY"),
    calmLensProjectId: required("CALMLENS_PROJECT_ID"),
    calmLensWebhookSecret: env.CALMLENS_WEBHOOK_SECRET || undefined,
    ageRestricted: choice(env.CALMLENS_AGE_RESTRICTED, "CALMLENS_AGE_RESTRICTED"),
    onError: choice(env.CALMLENS_ON_ERROR, "CALMLENS_ON_ERROR"),
    resourceTypes: parseResourceTypes(env.CALMLENS_RESOURCE_TYPES),
    heldTag: env.CALMLENS_HELD_TAG?.trim() || defaultModerationOptions.heldTag,
    restrictAccess: env.CALMLENS_RESTRICT_ACCESS === "true",
    calmLensBaseUrl: env.CALMLENS_BASE_URL || undefined,
  };
};

/** The fetch handler for a configuration. */
export const handlerFor = (config: Config) => {
  const cloudinary = new CloudinaryApi(
    config.cloudinaryCloudName,
    config.cloudinaryApiKey,
    config.cloudinaryApiSecret,
  );
  const client = new CalmLensServerClient({
    apiKey: config.calmLensApiKey,
    projectId: config.calmLensProjectId,
    ...(config.calmLensBaseUrl ? { baseUrl: config.calmLensBaseUrl } : {}),
  });
  const moderator = new CloudinaryModerator(cloudinary, client, {
    ageRestricted: config.ageRestricted,
    onError: config.onError,
    resourceTypes: config.resourceTypes,
    heldTag: config.heldTag,
    restrictAccess: config.restrictAccess,
  });
  return createHandler({
    moderator,
    client,
    cloudinaryWebhookSecret: config.cloudinaryWebhookSecret,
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
      console.error(`calmlens-cloudinary: ${(error as Error).message}`);
      if (!outgoing.headersSent) outgoing.writeHead(500);
      outgoing.end();
    }
  }).listen(port);
