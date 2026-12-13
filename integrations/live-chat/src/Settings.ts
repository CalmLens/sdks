import {
  boolean,
  type Decision,
  decisionList,
  integer,
  type ModerationSettings,
  readModerationSettings,
} from "@calmlens/chat-kit";

/** What the bot does beyond deleting a removed message: time-outs and bans, and when. */
export interface EnforcementSettings {
  /** A removed message with one of these decisions times its author out. */
  timeoutDecisions: ReadonlySet<Decision>;
  /** How long a time-out lasts, in seconds. Capped at the platform's longest. */
  timeoutSeconds: number;
  /** A removed message with one of these decisions bans its author. */
  banDecisions: ReadonlySet<Decision>;
  /** Removed messages within the strike window that time their author out (0: never). */
  strikesToTimeout: number;
  /** Removed messages within the strike window that ban their author (0: never). */
  strikesToBan: number;
  /** How far back strikes count, in minutes. */
  strikeWindowMinutes: number;
  /**
   * Whether an author CalmLens has suspended is timed out on the platform until the suspension
   * ends, and one it has banned is banned.
   */
  enforceAuthorStatus: boolean;
  /** Whether the broadcaster's and moderators' messages are moderated too. */
  moderateModerators: boolean;
  /** Logs what the bot would do and changes nothing on the platform. */
  dryRun: boolean;
}

export interface LiveSettings {
  moderation: ModerationSettings;
  enforcement: EnforcementSettings;
}

/**
 * The message is already on screen when the bot reads it, so every millisecond counts: CalmLens
 * classifies chat text well within two seconds, and ten is the longest worth waiting.
 */
const DEFAULT_TIMEOUT_MS = 2_000;
const MAX_TIMEOUT_MS = 10_000;

/** Reads the settings every live-chat bot shares, from `CALMLENS_*` environment variables. */
export const readLiveSettings = (env: Record<string, string | undefined>): LiveSettings => ({
  moderation: {
    ...readModerationSettings(env, {
      timeoutMs: DEFAULT_TIMEOUT_MS,
      maxTimeoutMs: MAX_TIMEOUT_MS,
      failureMode: "open",
    }),
    // Live chat carries text: emotes are the platform's own images, approved by it.
    moderateImages: false,
  },
  enforcement: {
    timeoutDecisions: decisionList(env, "CALMLENS_TIMEOUT_DECISIONS", []),
    timeoutSeconds: integer(env, "CALMLENS_TIMEOUT_SECONDS", 600, { min: 1, max: 1_209_600 }),
    banDecisions: decisionList(env, "CALMLENS_BAN_DECISIONS", []),
    strikesToTimeout: integer(env, "CALMLENS_STRIKES_TO_TIMEOUT", 0, { min: 0, max: 100 }),
    strikesToBan: integer(env, "CALMLENS_STRIKES_TO_BAN", 0, { min: 0, max: 100 }),
    strikeWindowMinutes: integer(env, "CALMLENS_STRIKE_WINDOW_MINUTES", 60, {
      min: 1,
      max: 10_080,
    }),
    enforceAuthorStatus: boolean(env, "CALMLENS_ENFORCE_AUTHOR_STATUS", false),
    moderateModerators: boolean(env, "CALMLENS_MODERATE_MODERATORS", false),
    dryRun: boolean(env, "CALMLENS_DRY_RUN", false),
  },
});
