import { Background, Moderator } from "@calmlens/chat-kit";
import { REST } from "@discordjs/rest";
import { WebSocketManager, WebSocketShardEvents } from "@discordjs/ws";
import { CalmLensServerClient } from "calmlens/server";
import { GatewayIntentBits } from "discord-api-types/v10";
import { readConfig } from "./config.ts";
import { DiscordApi } from "./DiscordApi.ts";
import { createDispatchHandler } from "./handler.ts";

const config = readConfig(process.env);
const { moderation } = config;

const client = new CalmLensServerClient({
  apiKey: moderation.apiKey,
  projectId: moderation.projectId,
  ...(moderation.baseUrl && { baseUrl: moderation.baseUrl }),
});

const handle = createDispatchHandler({
  config,
  // Discord's message IDs are unique across Discord.
  moderator: new Moderator({ client, settings: moderation, externalIdPrefix: "discord:" }),
  discord: new DiscordApi({ token: config.token }),
});

const background = new Background();
const gateway = new WebSocketManager({
  token: config.token,
  // Message Content is a privileged intent: turn it on in the developer portal.
  intents:
    GatewayIntentBits.Guilds | GatewayIntentBits.GuildMessages | GatewayIntentBits.MessageContent,
  rest: new REST().setToken(config.token),
});
gateway.on(WebSocketShardEvents.Dispatch, (payload) => {
  background.run(`Couldn't act on a Discord ${payload.t}`, () => handle(payload));
});
gateway.on(WebSocketShardEvents.Ready, (data) => {
  console.warn(`CalmLens for Discord connected as ${data.user.username}`);
});

const stop = async () => {
  await gateway.destroy();
  await background.idle();
  process.exit(0);
};
process.once("SIGTERM", stop);
process.once("SIGINT", stop);

await gateway.connect();
