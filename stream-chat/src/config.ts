import {
  type Decision,
  decisionList,
  integer,
  type ModerationSettings,
  optional,
  readModerationSettings,
  required,
} from "@calmlens/chat-kit";

export interface StreamConfig {
  moderation: ModerationSettings;
  /** The Stream app's API key and secret: the secret signs hooks and server requests. */
  apiKey: string;
  apiSecret: string;
  /** Stream's REST API, for flagging and deleting. */
  apiBaseUrl: string;
  /** What the sender sees in place of a message that wasn't sent. */
  blockedText: string;
  /**
   * The Stream user who flags messages for Stream's review queue, such as a moderator account.
   * Without one, nothing is flagged.
   */
  flagUserId: string | undefined;
  /** Delivered messages with these decisions are flagged too. A pending review always flags. */
  flagDecisions: ReadonlySet<Decision>;
  port: number;
}

/**
 * Stream gives the hook 1.5 seconds by default and 5 at most
 * (`before_message_send_hook_attempt_timeout_ms`). CalmLens answers within the default, leaving
 * time for the network: a later answer is too late, and Stream delivers the message.
 */
const DEFAULT_TIMEOUT_MS = 1_200;
const MAX_TIMEOUT_MS = 4_700;

export const readConfig = (env: Record<string, string | undefined>): StreamConfig => ({
  moderation: readModerationSettings(env, {
    timeoutMs: DEFAULT_TIMEOUT_MS,
    maxTimeoutMs: MAX_TIMEOUT_MS,
    failureMode: "open",
  }),
  apiKey: required(env, "STREAM_API_KEY"),
  apiSecret: required(env, "STREAM_API_SECRET"),
  apiBaseUrl: optional(env, "STREAM_API_BASE_URL") ?? "https://chat.stream-io-api.com",
  blockedText:
    optional(env, "STREAM_BLOCKED_TEXT") ??
    "This message wasn't sent because it breaks the community rules.",
  flagUserId: optional(env, "STREAM_FLAG_USER_ID"),
  flagDecisions: decisionList(env, "STREAM_FLAG_DECISIONS", ["limited"]),
  port: integer(env, "PORT", 3000, { min: 1, max: 65_535 }),
});
