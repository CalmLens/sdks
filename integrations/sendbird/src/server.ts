import { Moderator } from "@calmlens/chat-kit";
import { CalmLensServerClient } from "calmlens/server";
import { readConfig } from "./config.ts";
import { createHandler } from "./handler.ts";
import { SendbirdApi } from "./SendbirdApi.ts";

const config = readConfig(process.env);
const { moderation } = config;

const client = new CalmLensServerClient({
  apiKey: moderation.apiKey,
  projectId: moderation.projectId,
  ...(moderation.baseUrl && { baseUrl: moderation.baseUrl }),
});

const handler = createHandler({
  config,
  moderator: new Moderator({
    client,
    settings: moderation,
    // Message IDs are unique within a Sendbird application.
    externalIdPrefix: `sendbird:${config.applicationId}:`,
  }),
  sendbird: new SendbirdApi({ baseUrl: config.apiBaseUrl, apiToken: config.apiToken }),
});

const server = Bun.serve({ port: config.port, fetch: handler.fetch });
console.warn(`CalmLens for Sendbird listening on ${server.url}`);
