import type { Moderator, Verdict } from "@calmlens/chat-kit";
import type { EnforcementSettings } from "./Settings.ts";
import { Strikes } from "./Strikes.ts";

/** A live-chat message, as a platform bot hands it over. */
export interface LiveMessage {
  /** The platform's message ID. */
  id: string;
  /** The channel or live chat the message was sent in: its chat is one conversation. */
  channelId: string;
  /** The platform's ID for the author. */
  authorId: string;
  /** The author's name, for logs only: it is never sent to CalmLens. */
  authorName: string;
  text: string;
  /** Whether the author is the broadcaster or one of the channel's moderators. */
  privileged: boolean;
}

/** What a platform can do to a message and its author. */
export interface LivePlatform {
  /** Prefixed to IDs sent to CalmLens, such as `twitch:`, so platforms never collide. */
  readonly prefix: string;
  /** The longest time-out the platform allows, in seconds. */
  readonly maxTimeoutSeconds: number;
  deleteMessage(message: LiveMessage): Promise<void>;
  timeout(message: LiveMessage, seconds: number, reason: string): Promise<void>;
  ban(message: LiveMessage, reason: string): Promise<void>;
}

/** What happens to a message, besides whether CalmLens's verdict removes it. */
export interface Enforcement {
  delete: boolean;
  /** Seconds to time the author out for, or `null` for none. */
  timeoutSeconds: number | null;
  ban: boolean;
  /** Why, for the platform's moderation log. */
  reason: string;
}

export interface Outcome {
  message: LiveMessage;
  verdict: Verdict | null;
  enforcement: Enforcement;
  /** How long CalmLens took, in milliseconds. */
  moderationMs: number;
  /** Platform actions that failed, by action. */
  errors: { action: "delete" | "timeout" | "ban"; error: unknown }[];
}

export interface Log {
  info(message: string, details?: Record<string, unknown>): void;
  warn(message: string, details?: Record<string, unknown>): void;
  error(message: string, details?: Record<string, unknown>): void;
}

/** One JSON line per event on standard output: what container logs collect. */
const line =
  (stream: NodeJS.WriteStream, level: string) =>
  (message: string, details?: Record<string, unknown>) =>
    void stream.write(
      `${JSON.stringify({ time: new Date().toISOString(), level, message, ...details })}\n`,
    );

export const jsonLog: Log = {
  info: line(process.stdout, "info"),
  warn: line(process.stderr, "warn"),
  error: line(process.stderr, "error"),
};

const NONE: Enforcement = { delete: false, timeoutSeconds: null, ban: false, reason: "" };

/**
 * Decides what to do with a message from CalmLens's verdict and the author's strikes. Only a
 * message CalmLens decided against counts as a strike or times out and bans its author: a
 * failure removes a message only under the closed failure mode, and never punishes its author.
 */
export const decideEnforcement = (
  verdict: Verdict,
  settings: EnforcementSettings,
  strikes: number,
  maxTimeoutSeconds: number,
  now = Date.now(),
): Enforcement => {
  if (verdict.action !== "remove") return NONE;
  const cap = (seconds: number) => Math.max(1, Math.min(seconds, maxTimeoutSeconds));

  if (verdict.reason === "author") {
    const author = verdict.author;
    const reason = `CalmLens author status: ${author?.status ?? "unknown"}`;
    if (!settings.enforceAuthorStatus || !author) {
      return { delete: true, timeoutSeconds: null, ban: false, reason };
    }
    if (author.status === "banned")
      return { delete: true, timeoutSeconds: null, ban: true, reason };
    const seconds =
      author.statusUntil === null
        ? settings.timeoutSeconds
        : Math.ceil((author.statusUntil - now) / 1000);
    return { delete: true, timeoutSeconds: cap(seconds), ban: false, reason };
  }

  if (verdict.reason !== "decision") {
    return { delete: true, timeoutSeconds: null, ban: false, reason: "CalmLens check failed" };
  }

  const decision = verdict.decision ?? "unknown";
  const reason = `CalmLens decision: ${decision}`;
  const ban =
    settings.banDecisions.has(decision as never) ||
    (settings.strikesToBan > 0 && strikes >= settings.strikesToBan);
  if (ban) return { delete: true, timeoutSeconds: null, ban: true, reason };
  const timeout =
    settings.timeoutDecisions.has(decision as never) ||
    (settings.strikesToTimeout > 0 && strikes >= settings.strikesToTimeout);
  return {
    delete: true,
    timeoutSeconds: timeout ? cap(settings.timeoutSeconds) : null,
    ban: false,
    reason,
  };
};

export interface LiveModeratorOptions {
  moderator: Pick<Moderator, "moderate">;
  platform: LivePlatform;
  settings: EnforcementSettings;
  log?: Log;
  /** Called once a message has been handled, such as to count latency. */
  onOutcome?: (outcome: Outcome) => void;
}

/** Moderates live-chat messages with CalmLens and enforces the verdict on the platform. */
export class LiveModerator {
  readonly #options: LiveModeratorOptions;
  readonly #strikes: Strikes;
  readonly #log: Log;
  /** Messages handled recently, since platforms can deliver one twice. */
  readonly #seen = new Set<string>();

  constructor(options: LiveModeratorOptions) {
    this.#options = options;
    this.#strikes = new Strikes(options.settings.strikeWindowMinutes * 60_000);
    this.#log = options.log ?? jsonLog;
  }

  /** Handles one message. Never throws: platform failures are logged and returned. */
  async handle(message: LiveMessage): Promise<Outcome | null> {
    const { platform, settings } = this.#options;
    if (this.#seen.has(message.id)) return null;
    this.#seen.add(message.id);
    if (this.#seen.size > 10_000) {
      const oldest = this.#seen.values().next().value;
      if (oldest !== undefined) this.#seen.delete(oldest);
    }
    if (message.privileged && !settings.moderateModerators) return null;

    const started = performance.now();
    const verdict = await this.#options.moderator.moderate({
      id: message.id,
      conversationId: `${platform.prefix}${message.channelId}`,
      authorId: `${platform.prefix}${message.authorId}`,
      text: message.text,
      images: [],
    });
    const moderationMs = Math.round(performance.now() - started);

    const strikes =
      verdict.action === "remove" && verdict.reason === "decision"
        ? this.#strikes.add(message.authorId)
        : this.#strikes.count(message.authorId);
    const enforcement = decideEnforcement(verdict, settings, strikes, platform.maxTimeoutSeconds);
    const outcome: Outcome = { message, verdict, enforcement, moderationMs, errors: [] };

    if (verdict.reason === "failure") {
      this.#log.warn("CalmLens check failed", {
        messageId: message.id,
        action: verdict.action,
        error: String(verdict.error ?? "no decision in time"),
      });
    }
    if (enforcement.delete || enforcement.ban) {
      this.#log.info(settings.dryRun ? "Would enforce (dry run)" : "Enforcing", {
        messageId: message.id,
        channelId: message.channelId,
        authorId: message.authorId,
        decision: verdict.decision,
        reason: enforcement.reason,
        timeoutSeconds: enforcement.timeoutSeconds,
        ban: enforcement.ban,
        assetIds: verdict.assetIds,
        moderationMs,
      });
    }
    if (!settings.dryRun) await this.#enforce(message, enforcement, outcome);
    if (enforcement.ban) this.#strikes.clear(message.authorId);
    this.#options.onOutcome?.(outcome);
    return outcome;
  }

  async #enforce(message: LiveMessage, enforcement: Enforcement, outcome: Outcome) {
    const { platform } = this.#options;
    const run = async (action: "delete" | "timeout" | "ban", act: () => Promise<void>) => {
      try {
        await act();
      } catch (error) {
        outcome.errors.push({ action, error });
        this.#log.error(`Couldn't ${action}`, { messageId: message.id, error: String(error) });
      }
    };
    // Deleting first takes the message off screen soonest; a ban also clears it on most
    // platforms, but not on all, so it is deleted either way.
    if (enforcement.delete) await run("delete", () => platform.deleteMessage(message));
    if (enforcement.ban) {
      await run("ban", () => platform.ban(message, enforcement.reason));
    } else if (enforcement.timeoutSeconds !== null) {
      const seconds = enforcement.timeoutSeconds;
      await run("timeout", () => platform.timeout(message, seconds, enforcement.reason));
    }
  }
}
