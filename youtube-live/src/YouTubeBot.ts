import type { Moderator } from "@calmlens/chat-kit";
import {
  type EnforcementSettings,
  type LiveMessage,
  LiveModerator,
  type LivePlatform,
  type Log,
  type Outcome,
} from "@calmlens/live-chat";
import { msUntilReset, pollIntervalMs, type Quota } from "./Quota.ts";
import { type ChatItem, errorReason, QuotaExhausted, type YouTubeApi } from "./YouTubeApi.ts";

/** YouTube's longest temporary ban: a day. */
export const MAX_TIMEOUT_SECONDS = 86_400;

/** A message's text: what its author wrote, for the message types that carry any. */
const itemText = (item: ChatItem): string | null => {
  const { snippet } = item;
  switch (snippet.type) {
    case "textMessageEvent":
      return snippet.textMessageDetails?.messageText ?? snippet.displayMessage ?? null;
    case "superChatEvent":
      return snippet.superChatDetails?.userComment ?? null;
    case "memberMilestoneChatEvent":
      return snippet.memberMilestoneChatDetails?.userComment ?? null;
    default:
      return null;
  }
};

export interface YouTubeBotOptions {
  api: Pick<
    YouTubeApi,
    | "myChannelId"
    | "videoLiveChatId"
    | "activeBroadcastLiveChatId"
    | "listMessages"
    | "deleteMessage"
    | "ban"
  >;
  quota: Quota;
  moderator: Pick<Moderator, "moderate">;
  settings: EnforcementSettings;
  videoId: string | undefined;
  actionReserve: number;
  streamHours: number;
  minPollMs: number;
  idleCheckMs: number;
  log: Log;
  onOutcome?: (outcome: Outcome) => void;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Moderates one YouTube live chat at a time: the given video's, or the signed-in channel's live
 * broadcast. It polls the chat no faster than YouTube asks and spaces its polls so the day's
 * quota lasts, keeping a reserve for deletions and bans.
 */
export class YouTubeBot {
  readonly #options: YouTubeBotOptions;
  readonly #live: LiveModerator;
  readonly #now: () => number;
  #botChannelId: string | null = null;
  #liveChatId: string | null = null;
  #pageToken: string | undefined;
  /** Messages published before the bot started following a chat are history: not checked. */
  #followedSince = 0;
  #lastPollAt: number | null = null;
  #stopped = false;

  constructor(options: YouTubeBotOptions) {
    this.#options = options;
    this.#now = options.now ?? Date.now;
    const platform: LivePlatform = {
      prefix: "youtube:",
      maxTimeoutSeconds: MAX_TIMEOUT_SECONDS,
      deleteMessage: (message) => options.api.deleteMessage(message.id),
      timeout: (message, seconds) => options.api.ban(message.channelId, message.authorId, seconds),
      ban: (message) => options.api.ban(message.channelId, message.authorId),
    };
    this.#live = new LiveModerator({
      moderator: options.moderator,
      platform,
      settings: options.settings,
      log: options.log,
      ...(options.onOutcome && { onOutcome: options.onOutcome }),
    });
  }

  /** The live chat being followed, if any. */
  get liveChatId(): string | null {
    return this.#liveChatId;
  }

  /** Runs until `stop`: one step, then the wait it asks for. */
  async run(): Promise<void> {
    const sleep = this.#options.sleep ?? ((ms: number) => Bun.sleep(ms));
    await this.#options.quota.load();
    while (!this.#stopped) {
      const wait = await this.tick();
      if (!this.#stopped) await sleep(wait);
    }
  }

  stop(): void {
    this.#stopped = true;
  }

  /**
   * One step: looks for a live chat when there is none, else reads its new messages and checks
   * them. Returns how long to wait before the next step, in milliseconds.
   */
  async tick(): Promise<number> {
    const { log, quota, api } = this.#options;
    try {
      if (this.#botChannelId === null) this.#botChannelId = (await api.myChannelId()) ?? "";
      if (!this.#liveChatId) return await this.#find();
      return await this.#poll(this.#liveChatId);
    } catch (error) {
      if (error instanceof QuotaExhausted) {
        const wait = msUntilReset(this.#now()) + 60_000;
        log.error("YouTube API quota used up: waiting for it to reset", {
          call: error.call,
          spent: quota.spent,
          waitMs: wait,
        });
        return wait;
      }
      const reason = errorReason(error);
      if (
        reason === "liveChatEnded" ||
        reason === "liveChatNotFound" ||
        reason === "liveChatDisabled"
      ) {
        log.info("The live chat ended", { liveChatId: this.#liveChatId, reason });
        this.#leave();
        return this.#options.idleCheckMs;
      }
      if (reason === "rateLimitExceeded") return Math.max(this.#options.minPollMs, 5_000) * 2;
      log.error("Couldn't read YouTube live chat", { error: String(error) });
      return Math.max(this.#options.minPollMs, 10_000);
    }
  }

  async #find(): Promise<number> {
    const { api, videoId, log } = this.#options;
    const liveChatId = videoId
      ? await api.videoLiveChatId(videoId)
      : await api.activeBroadcastLiveChatId();
    if (!liveChatId) return this.#options.idleCheckMs;
    this.#liveChatId = liveChatId;
    this.#pageToken = undefined;
    this.#followedSince = this.#now();
    this.#lastPollAt = null;
    log.info("Moderating YouTube live chat", { liveChatId, videoId: videoId ?? null });
    return 0;
  }

  #leave(): void {
    this.#liveChatId = null;
    this.#pageToken = undefined;
    this.#lastPollAt = null;
  }

  async #poll(liveChatId: string): Promise<number> {
    const { api, quota } = this.#options;
    const now = this.#now();
    if (this.#lastPollAt !== null) await quota.addLive(now - this.#lastPollAt);
    this.#lastPollAt = now;

    const page = await api.listMessages(liveChatId, this.#pageToken, this.#options.actionReserve);
    this.#pageToken = page.nextPageToken ?? this.#pageToken;
    const messages = page.items.flatMap((item) => {
      const message = this.#message(liveChatId, item);
      return message ? [message] : [];
    });
    await Promise.all(messages.map((message) => this.#live.handle(message)));

    if (page.offlineAt) {
      this.#options.log.info("The live stream went offline", { liveChatId });
      this.#leave();
      return this.#options.idleCheckMs;
    }
    const interval = pollIntervalMs({
      quota,
      reserve: this.#options.actionReserve,
      streamHours: this.#options.streamHours,
      minMs: this.#options.minPollMs,
    });
    if (!Number.isFinite(interval)) throw new QuotaExhausted("liveChatMessages.list");
    return Math.max(interval, page.pollingIntervalMillis ?? 0);
  }

  #message(liveChatId: string, item: ChatItem): LiveMessage | null {
    const text = itemText(item);
    const author = item.authorDetails;
    const authorId = author?.channelId ?? item.snippet.authorChannelId;
    if (!text || !authorId) return null;
    if (Date.parse(item.snippet.publishedAt) < this.#followedSince) return null;
    if (authorId === this.#botChannelId) return null;
    return {
      id: item.id,
      channelId: liveChatId,
      authorId,
      authorName: author?.displayName ?? "",
      text,
      privileged: Boolean(author?.isChatOwner || author?.isChatModerator),
    };
  }
}
