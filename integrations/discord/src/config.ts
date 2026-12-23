import {
  boolean,
  integer,
  type ModerationSettings,
  optional,
  readModerationSettings,
  required,
} from "@calmlens/chat-kit";

export interface DiscordConfig {
  moderation: ModerationSettings;
  /** The bot's token, from the Discord developer portal. */
  token: string;
  /** How long to time out the author of a removed message, in seconds; 0 doesn't. */
  timeoutSeconds: number;
  /** How many different people and roles a message may mention; one with more goes. 0 sets no limit. */
  mentionLimit: number;
  /** Whether to check members' display names, and remove messages posted under one that breaks the policy. */
  checkNames: boolean;
  /** A channel where the bot reports what it removed. Optional. */
  logChannelId: string | undefined;
  /** Servers to moderate; empty moderates every server the bot is in. */
  guildIds: ReadonlySet<string>;
  /** Channels to moderate, with the threads in them; empty moderates every channel. */
  channelIds: ReadonlySet<string>;
  /** Members with any of these roles, such as moderators, aren't moderated. */
  exemptRoleIds: ReadonlySet<string>;
}

/** The highest mention limit the bot takes. */
export const MAX_MENTION_LIMIT = 100;

/** Discord's longest timeout: 28 days. */
export const MAX_TIMEOUT_SECONDS = 28 * 24 * 60 * 60;

const idList = (value: string | undefined): ReadonlySet<string> =>
  new Set(
    (value ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean),
  );

export const readConfig = (env: Record<string, string | undefined>): DiscordConfig => ({
  // Messages are checked after they're posted, so a check can wait for an image's decision.
  moderation: readModerationSettings(env, {
    timeoutMs: 15_000,
    maxTimeoutMs: 60_000,
    failureMode: "open",
  }),
  token: required(env, "DISCORD_TOKEN"),
  timeoutSeconds: integer(env, "DISCORD_TIMEOUT_SECONDS", 600, {
    min: 0,
    max: MAX_TIMEOUT_SECONDS,
  }),
  mentionLimit: integer(env, "DISCORD_MENTION_LIMIT", 20, { min: 0, max: MAX_MENTION_LIMIT }),
  checkNames: boolean(env, "DISCORD_CHECK_NAMES", false),
  logChannelId: optional(env, "DISCORD_LOG_CHANNEL_ID"),
  guildIds: idList(env.DISCORD_GUILD_IDS),
  channelIds: idList(env.DISCORD_CHANNEL_IDS),
  exemptRoleIds: idList(env.DISCORD_EXEMPT_ROLE_IDS),
});
