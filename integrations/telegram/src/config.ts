import {
  integer,
  type ModerationSettings,
  optional,
  readModerationSettings,
  required,
} from "@calmlens/chat-kit";

export interface TelegramConfig {
  moderation: ModerationSettings;
  /** The bot's token, from @BotFather. */
  token: string;
  /** How long to restrict the author of a removed message, in seconds; 0 doesn't. */
  restrictSeconds: number;
  /** A chat where the bot reports what it removed. Optional. */
  logChatId: string | undefined;
  /** Groups to moderate; empty moderates every group the bot is in. */
  chatIds: ReadonlySet<string>;
  /** Users, such as your moderators, whose messages aren't checked. */
  exemptUserIds: ReadonlySet<string>;
}

const idList = (value: string | undefined): ReadonlySet<string> =>
  new Set(
    (value ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean),
  );

export const readConfig = (env: Record<string, string | undefined>): TelegramConfig => ({
  moderation: readModerationSettings(env, {
    timeoutMs: 15_000,
    maxTimeoutMs: 60_000,
    failureMode: "open",
  }),
  token: required(env, "TELEGRAM_BOT_TOKEN"),
  // Telegram treats a restriction of more than 366 days as permanent.
  restrictSeconds: integer(env, "TELEGRAM_RESTRICT_SECONDS", 0, { min: 0, max: 366 * 86_400 }),
  logChatId: optional(env, "TELEGRAM_LOG_CHAT_ID"),
  chatIds: idList(env.TELEGRAM_CHAT_IDS),
  exemptUserIds: idList(env.TELEGRAM_EXEMPT_USER_IDS),
});
