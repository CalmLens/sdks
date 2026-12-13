import { createVerify } from "node:crypto";
import { ApiClient, HttpError, type OAuthClient, type OAuthTokens } from "@calmlens/live-chat";

/**
 * An app access token (client credentials), for public data and event subscriptions. It can't
 * be refreshed: a new one is requested when it expires or is refused.
 */
export class AppTokens {
  readonly #client: OAuthClient;
  readonly #fetch: typeof fetch;
  #token: { value: string; expiresAt: number } | null = null;
  #pending: Promise<string> | null = null;

  constructor(client: OAuthClient, fetchImpl: typeof fetch = fetch) {
    this.#client = client;
    this.#fetch = fetchImpl;
  }

  async accessToken(): Promise<string> {
    if (this.#token && this.#token.expiresAt - 60_000 > Date.now()) return this.#token.value;
    return this.refresh();
  }

  refresh(): Promise<string> {
    this.#pending ??= this.#request().finally(() => {
      this.#pending = null;
    });
    return this.#pending;
  }

  async #request(): Promise<string> {
    const response = await this.#fetch(this.#client.tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: this.#client.clientId,
        client_secret: this.#client.clientSecret ?? "",
      }),
    });
    const text = await response.text();
    if (!response.ok)
      throw new Error(`Kick app token request failed with ${response.status}: ${text}`);
    const body = JSON.parse(text) as { access_token: string; expires_in?: number };
    this.#token = {
      value: body.access_token,
      expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000,
    };
    return body.access_token;
  }
}

export interface KickApiOptions {
  apiUrl: string;
  /** The bot account's user token: who it is, deleting and banning. */
  userTokens: Pick<OAuthTokens, "accessToken" | "refresh">;
  /** The app's token: looking channels up and subscribing to their chat. */
  appTokens: Pick<AppTokens, "accessToken" | "refresh">;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

export interface Subscription {
  id: string;
  event: string;
  version: number;
  broadcaster_user_id: number;
}

/** The longest time-out Kick allows: 10,080 minutes (a week). */
export const MAX_TIMEOUT_MINUTES = 10_080;

/** The parts of Kick's public API the bot uses. */
export class KickApi {
  readonly #user: ApiClient;
  readonly #app: ApiClient;
  readonly #fetch: typeof fetch;
  readonly #apiUrl: string;

  constructor(options: KickApiOptions) {
    const common = {
      baseUrl: options.apiUrl,
      ...(options.fetch && { fetch: options.fetch }),
      ...(options.sleep && { sleep: options.sleep }),
    };
    this.#user = new ApiClient({ ...common, tokens: options.userTokens });
    this.#app = new ApiClient({ ...common, tokens: options.appTokens });
    this.#fetch = options.fetch ?? fetch;
    this.#apiUrl = options.apiUrl;
  }

  /** The signed-in bot account. */
  async me(): Promise<{ userId: number; name: string }> {
    const body = await this.#user.request<{ data: { user_id: number; name: string }[] }>(
      "GET",
      "users",
    );
    const user = body?.data[0];
    if (!user) throw new Error("Kick returned no user for the bot's token");
    return { userId: user.user_id, name: user.name };
  }

  /** Looks channels up by slug: their broadcasters' user IDs, by slug. */
  async broadcasterIds(slugs: readonly string[]): Promise<Map<string, number>> {
    const body = await this.#app.request<{ data: { broadcaster_user_id: number; slug: string }[] }>(
      "GET",
      "channels",
      { query: { slug: slugs } },
    );
    return new Map(
      (body?.data ?? []).map((channel) => [
        channel.slug.toLowerCase(),
        channel.broadcaster_user_id,
      ]),
    );
  }

  async subscriptions(broadcasterId: number): Promise<Subscription[]> {
    const body = await this.#app.request<{ data: Subscription[] }>("GET", "events/subscriptions", {
      query: { broadcaster_user_id: broadcasterId },
    });
    return body?.data ?? [];
  }

  /** Subscribes the app's webhook to a channel's chat messages. */
  async subscribeToChat(broadcasterId: number): Promise<void> {
    const body = await this.#app.request<{ data: { name: string; error?: string | null }[] }>(
      "POST",
      "events/subscriptions",
      {
        body: {
          broadcaster_user_id: broadcasterId,
          events: [{ name: "chat.message.sent", version: 1 }],
          method: "webhook",
        },
      },
    );
    const failed = body?.data.find((entry) => entry.error);
    if (failed) throw new Error(`Kick refused the ${failed.name} subscription: ${failed.error}`);
  }

  /** Deletes a chat message; one already gone counts as deleted. */
  async deleteMessage(messageId: string): Promise<void> {
    try {
      await this.#user.request("DELETE", `chat/${encodeURIComponent(messageId)}`);
    } catch (error) {
      if (error instanceof HttpError && error.status === 404) return;
      throw error;
    }
  }

  /** Bans a user from a channel, for `durationMinutes` or for good. */
  async ban(broadcasterId: number, userId: number, reason: string, durationMinutes?: number) {
    await this.#user.request("POST", "moderation/bans", {
      body: {
        broadcaster_user_id: broadcasterId,
        user_id: userId,
        reason: reason.slice(0, 100),
        ...(durationMinutes !== undefined && { duration: durationMinutes }),
      },
    });
  }

  /** The key Kick signs webhooks with, as PEM. Kick may rotate it. */
  async publicKey(): Promise<string> {
    const response = await this.#fetch(new URL("public-key", this.#apiUrl), {
      headers: { Accept: "application/json" },
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`Kick's public key request failed with ${response.status}`);
    const key = (JSON.parse(text) as { data?: { public_key?: string } }).data?.public_key;
    if (!key) throw new Error("Kick returned no public key");
    return key;
  }
}

/** Whether a webhook's signature is Kick's: RSA SHA-256 over `id.timestamp.body`. */
export const verifySignature = (
  publicKey: string,
  messageId: string,
  timestamp: string,
  body: string,
  signature: string,
): boolean => {
  try {
    return createVerify("RSA-SHA256")
      .update(`${messageId}.${timestamp}.${body}`)
      .verify(publicKey, signature, "base64");
  } catch {
    return false;
  }
};
