import { Background, Moderator } from "@calmlens/chat-kit";
import { CalmLensServerClient } from "calmlens/server";
import { readServerConfig } from "./config.ts";
import { createMessageHandler, type SlackMessageEvent } from "./handler.ts";
import { SlackApi } from "./SlackApi.ts";
import { receiveEvent } from "./webhook.ts";

const config = readServerConfig(process.env);
const { moderation } = config;

const client = new CalmLensServerClient({
  apiKey: moderation.apiKey,
  projectId: moderation.projectId,
  ...(moderation.baseUrl && { baseUrl: moderation.baseUrl }),
});
const moderator = new Moderator({ client, settings: moderation, externalIdPrefix: "slack:" });
const slack = new SlackApi({ botToken: config.botToken, userToken: config.userToken });

const background = new Background();
const handlers = new Map<string, ReturnType<typeof createMessageHandler>>();
/** Recent events, so one Slack delivers twice is handled once. */
const seen = new Set<string>();

const server = Bun.serve({
  port: config.port,
  fetch: async (request) => {
    const { pathname } = new URL(request.url);
    if (request.method === "GET" && pathname === "/health") return Response.json({ ok: true });
    if (request.method !== "POST" || pathname !== "/slack/events") {
      return Response.json({ error: "not found" }, { status: 404 });
    }
    const received = await receiveEvent(request, config.signingSecret);
    if (received instanceof Response) return received;
    if (received.event.type === "message" && !seen.has(received.event_id)) {
      seen.add(received.event_id);
      if (seen.size > 10_000) seen.delete(seen.values().next().value as string);
      let handle = handlers.get(received.team_id);
      if (!handle) {
        handle = createMessageHandler({ config, teamId: received.team_id, moderator, slack });
        handlers.set(received.team_id, handle);
      }
      const run = handle;
      // Slack wants an answer within three seconds, so the message is checked afterwards.
      background.run(`Couldn't act on Slack event ${received.event_id}`, () =>
        run(received.event as unknown as SlackMessageEvent),
      );
    }
    return Response.json({});
  },
});
console.warn(`CalmLens for Slack listening on ${server.url}`);

const stop = async () => {
  await server.stop();
  await background.idle();
  process.exit(0);
};
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
