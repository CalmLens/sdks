import { Background, Moderator } from "@calmlens/chat-kit";
import { CalmLensServerClient } from "calmlens/server";
import { readConfig } from "./config.ts";
import { createUpdateHandler } from "./handler.ts";
import { Poller } from "./Poller.ts";
import { TelegramApi } from "./TelegramApi.ts";

const config = readConfig(process.env);
const { moderation } = config;

const client = new CalmLensServerClient({
  apiKey: moderation.apiKey,
  projectId: moderation.projectId,
  ...(moderation.baseUrl && { baseUrl: moderation.baseUrl }),
});
const telegram = new TelegramApi({ token: config.token });
const handle = createUpdateHandler({
  config,
  moderator: new Moderator({ client, settings: moderation, externalIdPrefix: "telegram:" }),
  telegram,
});

// getUpdates only works without a webhook: remove one set earlier, keeping its pending updates.
await telegram.call("deleteWebhook", { drop_pending_updates: false });

const background = new Background();
const poller = new Poller(telegram, (update) =>
  background.run(`Couldn't act on Telegram update ${update.update_id}`, () => handle(update)),
);

const stop = async () => {
  poller.stop();
  await background.idle();
  process.exit(0);
};
process.once("SIGTERM", stop);
process.once("SIGINT", stop);

const me = await telegram.call<{ username?: string }>("getMe", {});
console.warn(`CalmLens for Telegram running as @${me.username}`);
await poller.run();
