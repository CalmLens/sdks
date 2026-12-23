import {
  boolean,
  integer,
  type ModerationSettings,
  optional,
  readModerationSettings,
  required,
} from "@calmlens/chat-kit";

export interface SlackConfig {
  moderation: ModerationSettings;
  /** The app's bot token (`xoxb-…`), which reads messages and files and posts reports. */
  botToken: string;
  /** A workspace admin's token for the app (`xoxp-…`), which deletes messages and their files. */
  userToken: string;
  /** Channels to moderate; empty moderates every channel the app is in. */
  channelIds: ReadonlySet<string>;
  /** Whether messages of the workspace's admins and owners are left unchecked. */
  exemptAdmins: boolean;
  /** A channel where the bot reports what it removed. Optional. */
  logChannelId: string | undefined;
}

export interface SlackServerConfig extends SlackConfig {
  /** Verifies that events come from Slack. */
  signingSecret: string;
  port: number;
}

export const readConfig = (env: Record<string, string | undefined>): SlackConfig => ({
  // Messages are checked after they're posted, so a check can wait for an image's decision.
  moderation: readModerationSettings(env, {
    timeoutMs: 15_000,
    maxTimeoutMs: 60_000,
    failureMode: "open",
  }),
  botToken: required(env, "SLACK_BOT_TOKEN"),
  userToken: required(env, "SLACK_USER_TOKEN"),
  channelIds: new Set(
    (env.SLACK_CHANNEL_IDS ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean),
  ),
  exemptAdmins: boolean(env, "SLACK_EXEMPT_ADMINS", false),
  logChannelId: optional(env, "SLACK_LOG_CHANNEL_ID"),
});

export const readServerConfig = (env: Record<string, string | undefined>): SlackServerConfig => ({
  ...readConfig(env),
  signingSecret: required(env, "SLACK_SIGNING_SECRET"),
  port: integer(env, "PORT", 3000, { min: 0, max: 65_535 }),
});
