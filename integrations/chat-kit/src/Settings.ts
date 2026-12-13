/** The moderation decisions CalmLens returns, strictest last. */
export const DECISIONS = ["allowed", "limited", "age-restricted", "blocked", "purged"] as const;
export type Decision = (typeof DECISIONS)[number];

/** What an integration does when CalmLens can't answer in time or fails: deliver or refuse. */
export type FailureMode = "open" | "closed";

/** The settings every chat integration shares, read from `CALMLENS_*` environment variables. */
export interface ModerationSettings {
  /** The CalmLens API key: a project key that can upload assets. */
  apiKey: string;
  /** The CalmLens project to moderate in. */
  projectId: string;
  /** The CalmLens API's base URL; leave unset for CalmLens's own. */
  baseUrl: string | undefined;
  /**
   * How long one message's checks may take in all, in milliseconds. A check that runs out of
   * time is a failure, handled by `failureMode`.
   */
  timeoutMs: number;
  /** Deliver (`open`) or refuse (`closed`) a message whose check failed or ran out of time. */
  failureMode: FailureMode;
  /** The decisions that remove a message. Others deliver it. */
  removeDecisions: ReadonlySet<Decision>;
  /**
   * How many earlier messages of a conversation to send with each message, so CalmLens reads it
   * as a reply (0 sends none). Messages are kept in memory, per conversation.
   */
  contextMessages: number;
  /** Whether to moderate images as well as text. */
  moderateImages: boolean;
  /** An uploader whose moderation policy and folder apply to the messages. Optional. */
  uploaderId: string | undefined;
}

type Env = Record<string, string | undefined>;

/** A setting that is missing or invalid, named by its environment variable. */
export class SettingsError extends Error {
  constructor(
    readonly variable: string,
    message: string,
  ) {
    super(`${variable}: ${message}`);
    this.name = "SettingsError";
  }
}

export const required = (env: Env, name: string): string => {
  const value = env[name]?.trim();
  if (!value) throw new SettingsError(name, "is required");
  return value;
};

export const optional = (env: Env, name: string): string | undefined =>
  env[name]?.trim() || undefined;

export const integer = (
  env: Env,
  name: string,
  fallback: number,
  { min, max }: { min: number; max: number },
): number => {
  const raw = optional(env, name);
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new SettingsError(name, `must be a whole number from ${min} to ${max}`);
  }
  return value;
};

export const boolean = (env: Env, name: string, fallback: boolean): boolean => {
  const raw = optional(env, name)?.toLowerCase();
  if (raw === undefined) return fallback;
  if (raw === "true" || raw === "1") return true;
  if (raw === "false" || raw === "0") return false;
  throw new SettingsError(name, "must be true or false");
};

export const oneOf = <T extends string>(
  env: Env,
  name: string,
  values: readonly T[],
  fallback: T,
): T => {
  const raw = optional(env, name)?.toLowerCase();
  if (raw === undefined) return fallback;
  if (!(values as readonly string[]).includes(raw)) {
    throw new SettingsError(name, `must be one of ${values.join(", ")}`);
  }
  return raw as T;
};

export const decisionList = (
  env: Env,
  name: string,
  fallback: readonly Decision[],
): ReadonlySet<Decision> => {
  const raw = optional(env, name);
  if (raw === undefined) return new Set(fallback);
  const values = raw
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  for (const value of values) {
    if (!(DECISIONS as readonly string[]).includes(value)) {
      throw new SettingsError(name, `${value} isn't a decision: use ${DECISIONS.join(", ")}`);
    }
  }
  return new Set(values as Decision[]);
};

/**
 * Reads the shared settings. `defaults.timeoutMs` is the integration's own default, such as a
 * pre-send hook's limit; `defaults.failureMode` likewise.
 */
export const readModerationSettings = (
  env: Env,
  defaults: { timeoutMs: number; maxTimeoutMs: number; failureMode: FailureMode },
): ModerationSettings => ({
  apiKey: required(env, "CALMLENS_API_KEY"),
  projectId: required(env, "CALMLENS_PROJECT_ID"),
  baseUrl: optional(env, "CALMLENS_BASE_URL"),
  timeoutMs: integer(env, "CALMLENS_TIMEOUT_MS", defaults.timeoutMs, {
    min: 100,
    max: defaults.maxTimeoutMs,
  }),
  failureMode: oneOf(env, "CALMLENS_FAILURE_MODE", ["open", "closed"], defaults.failureMode),
  removeDecisions: decisionList(env, "CALMLENS_REMOVE_DECISIONS", [
    "age-restricted",
    "blocked",
    "purged",
  ]),
  contextMessages: integer(env, "CALMLENS_CONTEXT_MESSAGES", 5, { min: 0, max: 20 }),
  moderateImages: boolean(env, "CALMLENS_MODERATE_IMAGES", true),
  uploaderId: optional(env, "CALMLENS_UPLOADER_ID"),
});
