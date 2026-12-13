import { ApiClient, HttpError, type OAuthTokens } from "@calmlens/live-chat";
import type { Call, Quota } from "./Quota.ts";

/** A live chat message, as `liveChatMessages.list` returns it (the fields the bot reads). */
export interface ChatItem {
  id: string;
  snippet: {
    type: string;
    publishedAt: string;
    authorChannelId?: string;
    displayMessage?: string;
    textMessageDetails?: { messageText?: string };
    superChatDetails?: { userComment?: string };
    memberMilestoneChatDetails?: { userComment?: string };
  };
  authorDetails?: {
    channelId: string;
    displayName?: string;
    isChatOwner?: boolean;
    isChatModerator?: boolean;
  };
}

export interface ChatPage {
  items: ChatItem[];
  nextPageToken?: string;
  pollingIntervalMillis?: number;
  offlineAt?: string;
}

/** The first `reason` of a YouTube API error, such as `quotaExceeded` or `liveChatEnded`. */
export const errorReason = (error: unknown): string | null => {
  if (!(error instanceof HttpError)) return null;
  const body = error.json() as { error?: { errors?: { reason?: string }[] } } | null;
  return body?.error?.errors?.[0]?.reason ?? null;
};

/** The quota ran out: YouTube refused the call, or the bot kept the units for something else. */
export class QuotaExhausted extends Error {
  constructor(readonly call: Call) {
    super(`Not enough YouTube API quota left for ${call}`);
    this.name = "QuotaExhausted";
  }
}

export interface YouTubeApiOptions {
  baseUrl: string;
  tokens: Pick<OAuthTokens, "accessToken" | "refresh">;
  quota: Quota;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

/** The YouTube Data API calls the bot makes, each counted against the day's quota. */
export class YouTubeApi {
  readonly #api: ApiClient;
  readonly #quota: Quota;

  constructor(options: YouTubeApiOptions) {
    this.#quota = options.quota;
    this.#api = new ApiClient({
      baseUrl: options.baseUrl,
      tokens: options.tokens,
      // Only server errors are retried here: a retried 403 would spend quota for nothing.
      retryDelay: (response) => (response.status === 503 || response.status === 500 ? 1000 : null),
      maxRetries: 1,
      ...(options.fetch && { fetch: options.fetch }),
      ...(options.sleep && { sleep: options.sleep }),
    });
  }

  async #call<T>(
    call: Call,
    method: string,
    path: string,
    options: Parameters<ApiClient["request"]>[2] = {},
    reserve = 0,
  ): Promise<T | null> {
    if (!this.#quota.allows(call, reserve)) throw new QuotaExhausted(call);
    // YouTube charges a call whether or not it succeeds.
    await this.#quota.spend(call);
    try {
      return await this.#api.request<T>(method, path, options);
    } catch (error) {
      if (errorReason(error) === "quotaExceeded") {
        this.#quota.exhaust();
        throw new QuotaExhausted(call);
      }
      throw error;
    }
  }

  /** The channel the bot is signed in as. */
  async myChannelId(): Promise<string | null> {
    const body = await this.#call<{ items?: { id: string }[] }>(
      "channels.list",
      "GET",
      "channels",
      {
        query: { part: "id", mine: "true" },
      },
    );
    return body?.items?.[0]?.id ?? null;
  }

  /** A video's live chat, while it is live. */
  async videoLiveChatId(videoId: string): Promise<string | null> {
    const body = await this.#call<{
      items?: { liveStreamingDetails?: { activeLiveChatId?: string } }[];
    }>("videos.list", "GET", "videos", { query: { part: "liveStreamingDetails", id: videoId } });
    return body?.items?.[0]?.liveStreamingDetails?.activeLiveChatId ?? null;
  }

  /** The live chat of the signed-in channel's broadcast that is live now. */
  async activeBroadcastLiveChatId(): Promise<string | null> {
    const body = await this.#call<{ items?: { snippet?: { liveChatId?: string } }[] }>(
      "liveBroadcasts.list",
      "GET",
      "liveBroadcasts",
      {
        query: { part: "snippet", broadcastStatus: "active", broadcastType: "all", maxResults: 1 },
      },
    );
    return body?.items?.find((item) => item.snippet?.liveChatId)?.snippet?.liveChatId ?? null;
  }

  async listMessages(liveChatId: string, pageToken: string | undefined, reserve: number) {
    const page = await this.#call<ChatPage>(
      "liveChatMessages.list",
      "GET",
      "liveChat/messages",
      {
        query: {
          liveChatId,
          part: "snippet,authorDetails",
          maxResults: 2000,
          ...(pageToken && { pageToken }),
        },
      },
      reserve,
    );
    return page ?? { items: [] };
  }

  /** Deletes a message; one already gone counts as deleted. */
  async deleteMessage(messageId: string): Promise<void> {
    try {
      await this.#call("liveChatMessages.delete", "DELETE", "liveChat/messages", {
        query: { id: messageId },
      });
    } catch (error) {
      if (error instanceof HttpError && error.status === 404) return;
      throw error;
    }
  }

  /** Bans a channel from a live chat, for `durationSeconds` or for good. */
  async ban(liveChatId: string, channelId: string, durationSeconds?: number): Promise<void> {
    await this.#call("liveChatBans.insert", "POST", "liveChat/bans", {
      query: { part: "snippet" },
      body: {
        snippet: {
          liveChatId,
          type: durationSeconds === undefined ? "permanent" : "temporary",
          ...(durationSeconds !== undefined && { banDurationSeconds: durationSeconds }),
          bannedUserDetails: { channelId },
        },
      },
    });
  }
}
