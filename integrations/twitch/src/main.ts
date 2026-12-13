import { Moderator } from "@calmlens/chat-kit";
import { jsonLog, OAuthTokens, Stats, TokenFile } from "@calmlens/live-chat";
import { CalmLensServerClient } from "calmlens/server";
import { readConfig } from "./config.ts";
import { Helix } from "./Helix.ts";
import { TwitchBot } from "./TwitchBot.ts";

const log = jsonLog;

const fail = (error: unknown): never => {
  // A missing setting or sign-in needs the operator: say so in one line and stop.
  log.error("The bot couldn't start", {
    error: error instanceof Error ? error.message : String(error),
  });
  process.exit(1);
};

const config = (() => {
  try {
    return readConfig(process.env);
  } catch (error) {
    return fail(error);
  }
})();
const { moderation } = config;

const tokens = new OAuthTokens({
  client: {
    tokenUrl: new URL("token", config.authUrl).toString(),
    clientId: config.clientId,
    clientSecret: config.clientSecret,
  },
  file: new TokenFile(config.tokenFile),
  ...(config.refreshToken && { refreshToken: config.refreshToken }),
});

const stats = new Stats(log);
const bot = new TwitchBot({
  helix: new Helix({
    helixUrl: config.helixUrl,
    authUrl: config.authUrl,
    clientId: config.clientId,
    tokens,
  }),
  moderator: new Moderator({
    client: new CalmLensServerClient({
      apiKey: moderation.apiKey,
      projectId: moderation.projectId,
      ...(moderation.baseUrl && { baseUrl: moderation.baseUrl }),
    }),
    settings: moderation,
    externalIdPrefix: "twitch:",
  }),
  settings: config.enforcement,
  channels: config.channels,
  autoMod: config.autoMod,
  eventSubUrl: config.eventSubUrl,
  log,
  onOutcome: stats.record,
});

const stopStats = stats.every(60_000);
await bot.start().catch(fail);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    await bot.stop();
    stopStats();
    stats.flush();
    process.exit(0);
  });
}
