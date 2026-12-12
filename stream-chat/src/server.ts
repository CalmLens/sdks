import { Moderator } from "@calmlens/chat-kit";
import { CalmLensServerClient } from "calmlens/server";
import { readConfig } from "./config.ts";
import { createHandler } from "./handler.ts";
import { StreamApi } from "./StreamApi.ts";

const config = readConfig(process.env);
const { moderation } = config;

const client = new CalmLensServerClient({
  apiKey: moderation.apiKey,
  projectId: moderation.projectId,
  ...(moderation.baseUrl && { baseUrl: moderation.baseUrl }),
});

const handler = createHandler({
  config,
  moderator: new Moderator({ client, settings: moderation, externalIdPrefix: "stream:" }),
  stream: new StreamApi({
    apiKey: config.apiKey,
    apiSecret: config.apiSecret,
    baseUrl: config.apiBaseUrl,
  }),
});

const server = Bun.serve({ port: config.port, fetch: handler.fetch });
console.warn(`CalmLens for Stream Chat listening on ${server.url}`);
