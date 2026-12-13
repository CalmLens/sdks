import { Moderator } from "@calmlens/chat-kit";
import { jsonLog, OAuthTokens, Stats, TokenFile } from "@calmlens/live-chat";
import { CalmLensServerClient } from "calmlens/server";
import { readConfig } from "./config.ts";
import { AppTokens, KickApi } from "./KickApi.ts";
import { KickBot } from "./KickBot.ts";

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

const client = {
  tokenUrl: new URL("token", config.authUrl).toString(),
  clientId: config.clientId,
  clientSecret: config.clientSecret,
};
const stats = new Stats(log);
const bot = new KickBot({
  api: new KickApi({
    apiUrl: config.apiUrl,
    userTokens: new OAuthTokens({
      client,
      file: new TokenFile(config.tokenFile),
      ...(config.refreshToken && { refreshToken: config.refreshToken }),
    }),
    appTokens: new AppTokens(client),
  }),
  moderator: new Moderator({
    client: new CalmLensServerClient({
      apiKey: moderation.apiKey,
      projectId: moderation.projectId,
      ...(moderation.baseUrl && { baseUrl: moderation.baseUrl }),
    }),
    settings: moderation,
    externalIdPrefix: "kick:",
  }),
  settings: config.enforcement,
  channels: config.channels,
  webhookPath: config.webhookPath,
  log,
  onOutcome: stats.record,
});

// Listen first: Kick may deliver messages as soon as a subscription is made.
const server = Bun.serve({ port: config.port, fetch: bot.fetch });
await bot.start().catch(fail);
log.info("Listening for Kick webhooks", {
  url: new URL(config.webhookPath, server.url).toString(),
});
const stopStats = stats.every(60_000);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    await server.stop();
    await bot.idle();
    stopStats();
    stats.flush();
    process.exit(0);
  });
}
