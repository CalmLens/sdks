import { Moderator } from "@calmlens/chat-kit";
import { jsonLog, OAuthTokens, Stats, TokenFile } from "@calmlens/live-chat";
import { CalmLensServerClient } from "calmlens/server";
import { readConfig } from "./config.ts";
import { pollIntervalMs, Quota } from "./Quota.ts";
import { YouTubeApi } from "./YouTubeApi.ts";
import { YouTubeBot } from "./YouTubeBot.ts";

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

const quota = new Quota(config.dailyQuota, config.quotaFile);
await quota.load().catch(fail);
const tokens = new OAuthTokens({
  client: {
    tokenUrl: config.tokenUrl,
    clientId: config.clientId,
    clientSecret: config.clientSecret,
  },
  file: new TokenFile(config.tokenFile),
  ...(config.refreshToken && { refreshToken: config.refreshToken }),
});
await tokens.accessToken().catch(fail);

const stats = new Stats(log);
const bot = new YouTubeBot({
  api: new YouTubeApi({ baseUrl: config.apiUrl, tokens, quota }),
  quota,
  moderator: new Moderator({
    client: new CalmLensServerClient({
      apiKey: moderation.apiKey,
      projectId: moderation.projectId,
      ...(moderation.baseUrl && { baseUrl: moderation.baseUrl }),
    }),
    settings: moderation,
    externalIdPrefix: "youtube:",
  }),
  settings: config.enforcement,
  videoId: config.videoId,
  actionReserve: config.actionReserve,
  streamHours: config.streamHours,
  minPollMs: config.minPollSeconds * 1000,
  idleCheckMs: config.idleCheckSeconds * 1000,
  log,
  onOutcome: stats.record,
});

log.info("Starting the YouTube live chat bot", {
  videoId: config.videoId ?? null,
  dailyQuota: config.dailyQuota,
  quotaSpentToday: quota.spent,
  pollIntervalMs: pollIntervalMs({
    quota,
    reserve: config.actionReserve,
    streamHours: config.streamHours,
    minMs: config.minPollSeconds * 1000,
  }),
});
const stopStats = stats.every(60_000);
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    bot.stop();
    stopStats();
    stats.flush();
    process.exit(0);
  });
}
await bot.run();
