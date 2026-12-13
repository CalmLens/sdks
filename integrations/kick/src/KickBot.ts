import type { Moderator } from "@calmlens/chat-kit";
import {
  type EnforcementSettings,
  type LiveMessage,
  LiveModerator,
  type LivePlatform,
  type Log,
  type Outcome,
} from "@calmlens/live-chat";
import { type KickApi, MAX_TIMEOUT_MINUTES, verifySignature } from "./KickApi.ts";

/** A `chat.message.sent` (v1) event's fields the bot reads. */
interface ChatEvent {
  message_id: string;
  broadcaster: { user_id: number };
  sender: { user_id: number; username: string; identity?: { badges?: { type: string }[] } | null };
  content: string;
}

const PRIVILEGED_BADGES = new Set(["broadcaster", "moderator"]);

/** Kick writes emotes inline as `[emote:<id>:<name>]`: CalmLens reads their names. */
export const emoteText = (content: string) => content.replace(/\[emote:\d+:([^\]]*)\]/g, "$1");

/** Webhooks older than this are refused as replays. */
const MAX_AGE_MS = 10 * 60_000;

/** How often a failed signature check may fetch Kick's key again, in case it was rotated. */
const KEY_REFRESH_MS = 5 * 60_000;

export interface KickBotOptions {
  api: Pick<
    KickApi,
    | "me"
    | "broadcasterIds"
    | "subscriptions"
    | "subscribeToChat"
    | "deleteMessage"
    | "ban"
    | "publicKey"
  >;
  moderator: Pick<Moderator, "moderate">;
  settings: EnforcementSettings;
  channels: readonly string[];
  webhookPath: string;
  log: Log;
  onOutcome?: (outcome: Outcome) => void;
  now?: () => number;
}

/**
 * Moderates Kick channels' chat: subscribes the app's webhook to their messages, checks each one
 * it receives, and deletes, times out or bans as the bot account, a moderator of each channel.
 */
export class KickBot {
  readonly #options: KickBotOptions;
  readonly #live: LiveModerator;
  readonly #now: () => number;
  #botUserId: number | null = null;
  #broadcasterIds = new Set<number>();
  #publicKey: string | null = null;
  #keyFetchedAt = 0;
  readonly #pending = new Set<Promise<unknown>>();

  constructor(options: KickBotOptions) {
    this.#options = options;
    this.#now = options.now ?? Date.now;
    const minutes = (seconds: number) =>
      Math.min(MAX_TIMEOUT_MINUTES, Math.max(1, Math.ceil(seconds / 60)));
    const platform: LivePlatform = {
      prefix: "kick:",
      maxTimeoutSeconds: MAX_TIMEOUT_MINUTES * 60,
      deleteMessage: (message) => options.api.deleteMessage(message.id),
      timeout: (message, seconds, reason) =>
        options.api.ban(
          Number(message.channelId),
          Number(message.authorId),
          reason,
          minutes(seconds),
        ),
      ban: (message, reason) =>
        options.api.ban(Number(message.channelId), Number(message.authorId), reason),
    };
    this.#live = new LiveModerator({
      moderator: options.moderator,
      platform,
      settings: options.settings,
      log: options.log,
      ...(options.onOutcome && { onOutcome: options.onOutcome }),
    });
  }

  /** Checks the bot's token, looks the channels up and subscribes to the ones not subscribed. */
  async start(): Promise<void> {
    const { api, log, channels } = this.#options;
    const bot = await api.me();
    this.#botUserId = bot.userId;
    const ids = await api.broadcasterIds(channels);
    const missing = channels.filter((slug) => !ids.has(slug));
    if (missing.length > 0) throw new Error(`There's no Kick channel named ${missing.join(", ")}`);
    this.#broadcasterIds = new Set(ids.values());
    for (const [slug, broadcasterId] of ids) {
      const existing = await api.subscriptions(broadcasterId);
      if (existing.some((subscription) => subscription.event === "chat.message.sent")) continue;
      await api.subscribeToChat(broadcasterId);
      log.info("Subscribed to Kick chat", { channel: slug, broadcasterId });
    }
    this.#publicKey = await api.publicKey();
    this.#keyFetchedAt = this.#now();
    log.info("Moderating Kick chat", { bot: bot.name, channels });
  }

  /** Resolves once every message received so far has been handled. */
  async idle(): Promise<void> {
    while (this.#pending.size > 0) await Promise.allSettled([...this.#pending]);
  }

  /**
   * Kick's webhook endpoint. Answers at once, once the signature checks out, and handles the
   * message after: Kick unsubscribes a webhook that keeps failing.
   */
  readonly fetch = async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    if (url.pathname === "/healthz") return new Response("ok");
    if (url.pathname !== this.#options.webhookPath)
      return new Response("Not found", { status: 404 });
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });

    const body = await request.text();
    const messageId = request.headers.get("Kick-Event-Message-Id") ?? "";
    const timestamp = request.headers.get("Kick-Event-Message-Timestamp") ?? "";
    const signature = request.headers.get("Kick-Event-Signature") ?? "";
    if (!(await this.#verified(messageId, timestamp, body, signature))) {
      return new Response("Invalid signature", { status: 401 });
    }
    const sentAt = Date.parse(timestamp);
    if (!Number.isFinite(sentAt) || Math.abs(this.#now() - sentAt) > MAX_AGE_MS) {
      return new Response("Stale event", { status: 400 });
    }
    const type = request.headers.get("Kick-Event-Type");
    if (type !== "chat.message.sent") return new Response(null, { status: 204 });

    let event: ChatEvent;
    try {
      event = JSON.parse(body) as ChatEvent;
    } catch {
      return new Response("Invalid JSON", { status: 400 });
    }
    const handling = this.#onChat(event).catch((error) => {
      this.#options.log.error("Couldn't handle a Kick message", { error: String(error) });
    });
    this.#pending.add(handling);
    void handling.finally(() => this.#pending.delete(handling));
    return new Response(null, { status: 204 });
  };

  async #verified(messageId: string, timestamp: string, body: string, signature: string) {
    if (!messageId || !timestamp || !signature) return false;
    if (!this.#publicKey) {
      this.#publicKey = await this.#options.api.publicKey();
      this.#keyFetchedAt = this.#now();
    }
    if (verifySignature(this.#publicKey, messageId, timestamp, body, signature)) return true;
    // Kick may have rotated its key: fetch it again, now and then.
    if (this.#now() - this.#keyFetchedAt < KEY_REFRESH_MS) return false;
    this.#publicKey = await this.#options.api.publicKey();
    this.#keyFetchedAt = this.#now();
    return verifySignature(this.#publicKey, messageId, timestamp, body, signature);
  }

  async #onChat(event: ChatEvent): Promise<void> {
    const broadcasterId = event.broadcaster.user_id;
    if (!this.#broadcasterIds.has(broadcasterId)) return;
    if (event.sender.user_id === this.#botUserId) return;
    const message: LiveMessage = {
      id: event.message_id,
      channelId: String(broadcasterId),
      authorId: String(event.sender.user_id),
      authorName: event.sender.username,
      text: emoteText(event.content),
      privileged:
        event.sender.user_id === broadcasterId ||
        (event.sender.identity?.badges ?? []).some((badge) => PRIVILEGED_BADGES.has(badge.type)),
    };
    await this.#live.handle(message);
  }
}
