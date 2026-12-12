const API = "https://discord.com/api/v10";
const USER_AGENT = "DiscordBot (https://github.com/CalmLens/sdks, 0.1.0)";

/** A Discord REST request that failed, with Discord's status and answer. */
export class DiscordApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
  ) {
    super(`Discord answered ${status}: ${body.slice(0, 200)}`);
    this.name = "DiscordApiError";
  }
}

/** The Discord REST calls the bot makes, each retried once after a rate limit. */
export class DiscordApi {
  constructor(
    private readonly options: {
      token: string;
      baseUrl?: string;
      fetch?: typeof fetch;
      sleep?: (ms: number) => Promise<void>;
    },
  ) {}

  /** Deletes a message. Needs Manage Messages in its channel. */
  deleteMessage(channelId: string, messageId: string, reason: string) {
    return this.#send("DELETE", `/channels/${channelId}/messages/${messageId}`, { reason });
  }

  /** Times a member out until `until`, at most 28 days ahead. Needs Moderate Members. */
  timeOut(guildId: string, userId: string, until: Date, reason: string) {
    return this.#send("PATCH", `/guilds/${guildId}/members/${userId}`, {
      reason,
      body: { communication_disabled_until: until.toISOString() },
    });
  }

  /** Posts a message to a channel, mentioning nobody. */
  postMessage(channelId: string, content: string) {
    return this.#send("POST", `/channels/${channelId}/messages`, {
      body: { content, allowed_mentions: { parse: [] } },
    });
  }

  async #send(
    method: string,
    path: string,
    { body, reason }: { body?: unknown; reason?: string },
    attempt = 0,
  ): Promise<unknown> {
    const response = await (this.options.fetch ?? fetch)(`${this.options.baseUrl ?? API}${path}`, {
      method,
      headers: {
        Authorization: `Bot ${this.options.token}`,
        "User-Agent": USER_AGENT,
        ...(body !== undefined && { "Content-Type": "application/json" }),
        ...(reason && { "X-Audit-Log-Reason": encodeURIComponent(reason.slice(0, 512)) }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    if (response.status === 429 && attempt === 0) {
      const retryAfter = Number((JSON.parse(text || "{}") as { retry_after?: number }).retry_after);
      await (this.options.sleep ?? Bun.sleep)(
        Number.isFinite(retryAfter) ? retryAfter * 1000 : 1000,
      );
      return this.#send(method, path, { body, reason }, attempt + 1);
    }
    if (!response.ok) throw new DiscordApiError(response.status, text);
    return text ? JSON.parse(text) : null;
  }
}
