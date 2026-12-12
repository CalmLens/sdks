import { ApiClient, HttpError, type OAuthTokens } from "@calmlens/live-chat";

export interface HelixOptions {
  helixUrl: string;
  authUrl: string;
  clientId: string;
  tokens: Pick<OAuthTokens, "accessToken" | "refresh">;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

/** The token's owner, as Twitch's validate endpoint reports it. */
export interface TokenOwner {
  userId: string;
  login: string;
  scopes: string[];
}

/**
 * Waits for Twitch's rate-limit bucket to refill (`Ratelimit-Reset`, in epoch seconds) after a
 * 429, and briefly after a conflicting ban (409) or an unavailable server (503).
 */
export const helixRetryDelay = (response: Response, now = Date.now()): number | null => {
  if (response.status === 429) {
    const reset = Number(response.headers.get("Ratelimit-Reset"));
    return Number.isFinite(reset) && reset > 0 ? Math.max(250, reset * 1000 - now) : 1000;
  }
  if (response.status === 409 || response.status === 503) return 1000;
  return null;
};

/** The parts of Twitch's Helix API the bot uses. */
export class Helix {
  readonly #api: ApiClient;
  readonly #auth: ApiClient;

  constructor(options: HelixOptions) {
    const common = {
      tokens: options.tokens,
      headers: { "Client-Id": options.clientId },
      retryDelay: (response: Response) => helixRetryDelay(response),
      ...(options.fetch && { fetch: options.fetch }),
      ...(options.sleep && { sleep: options.sleep }),
    };
    this.#api = new ApiClient({ ...common, baseUrl: options.helixUrl });
    this.#auth = new ApiClient({ ...common, baseUrl: options.authUrl });
  }

  async validate(): Promise<TokenOwner> {
    const body = await this.#auth.request<{ user_id: string; login: string; scopes?: string[] }>(
      "GET",
      "validate",
    );
    if (!body?.user_id) throw new Error("Twitch's token isn't a user token");
    return { userId: body.user_id, login: body.login, scopes: body.scopes ?? [] };
  }

  /** Looks a channel up by login; `null` when there's no such channel. */
  async userId(login: string): Promise<string | null> {
    const body = await this.#api.request<{ data: { id: string }[] }>("GET", "users", {
      query: { login },
    });
    return body?.data[0]?.id ?? null;
  }

  async subscribe(
    type: string,
    version: string,
    condition: Record<string, string>,
    sessionId: string,
  ): Promise<void> {
    await this.#api.request("POST", "eventsub/subscriptions", {
      body: { type, version, condition, transport: { method: "websocket", session_id: sessionId } },
    });
  }

  /**
   * Deletes a message. One that is already gone, or too old to delete (6 hours), counts as
   * deleted: returns `false` then.
   */
  async deleteMessage(broadcasterId: string, moderatorId: string, messageId: string) {
    try {
      await this.#api.request("DELETE", "moderation/chat", {
        query: { broadcaster_id: broadcasterId, moderator_id: moderatorId, message_id: messageId },
      });
      return true;
    } catch (error) {
      if (error instanceof HttpError && error.status === 404) return false;
      throw error;
    }
  }

  /**
   * Bans a user, or times them out for `durationSeconds`. A user already banned stays banned:
   * returns `false` then.
   */
  async ban(
    broadcasterId: string,
    moderatorId: string,
    userId: string,
    reason: string,
    durationSeconds?: number,
  ) {
    try {
      await this.#api.request("POST", "moderation/bans", {
        query: { broadcaster_id: broadcasterId, moderator_id: moderatorId },
        body: {
          data: {
            user_id: userId,
            reason: reason.slice(0, 500),
            ...(durationSeconds !== undefined && { duration: durationSeconds }),
          },
        },
      });
      return true;
    } catch (error) {
      if (
        error instanceof HttpError &&
        error.status === 400 &&
        /already banned/i.test(error.body)
      ) {
        return false;
      }
      throw error;
    }
  }

  /** Allows or denies a message AutoMod held. One decided or expired since is left as it is. */
  async resolveHeld(moderatorId: string, messageId: string, action: "ALLOW" | "DENY") {
    try {
      await this.#api.request("POST", "moderation/automod/message", {
        body: { user_id: moderatorId, msg_id: messageId, action },
      });
      return true;
    } catch (error) {
      if (error instanceof HttpError && (error.status === 400 || error.status === 404)) {
        return false;
      }
      throw error;
    }
  }
}
