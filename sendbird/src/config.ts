import {
  integer,
  type ModerationSettings,
  optional,
  readModerationSettings,
  required,
} from "@calmlens/chat-kit";

export interface SendbirdConfig {
  moderation: ModerationSettings;
  /** The Sendbird application ID, which names its API's host. */
  applicationId: string;
  /** The master API token: it signs Sendbird's webhooks, and secondary tokens can't check them. */
  apiToken: string;
  /** Sendbird's Platform API, `https://api-<application ID>.sendbird.com/v3` unless set. */
  apiBaseUrl: string;
  /** How long to mute the author of a removed message, in seconds; 0 doesn't mute. */
  muteSeconds: number;
  port: number;
}

/** After-send checks: nobody waits on them, so they can take as long as an image needs. */
const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_TIMEOUT_MS = 60_000;

export const readConfig = (env: Record<string, string | undefined>): SendbirdConfig => {
  const applicationId = required(env, "SENDBIRD_APPLICATION_ID");
  return {
    moderation: readModerationSettings(env, {
      timeoutMs: DEFAULT_TIMEOUT_MS,
      maxTimeoutMs: MAX_TIMEOUT_MS,
      failureMode: "open",
    }),
    applicationId,
    apiToken: required(env, "SENDBIRD_API_TOKEN"),
    apiBaseUrl:
      optional(env, "SENDBIRD_API_BASE_URL") ?? `https://api-${applicationId}.sendbird.com/v3`,
    // Sendbird's own maximum is ten years, which it treats as permanent.
    muteSeconds: integer(env, "SENDBIRD_MUTE_SECONDS", 0, { min: 0, max: 315_360_000 }),
    port: integer(env, "PORT", 3000, { min: 1, max: 65_535 }),
  };
};
