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

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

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

  /**
   * Deletes a message. Needs Manage Messages in its channel. One already gone counts as done:
   * `false` says it was.
   */
  async deleteMessage(channelId: string, messageId: string, reason: string): Promise<boolean> {
    try {
      await this.#send("DELETE", `/channels/${channelId}/messages/${messageId}`, { reason });
      return true;
    } catch (error) {
      if (error instanceof DiscordApiError && error.status === 404) return false;
      throw error;
    }
  }

  /** A channel or thread's type and, for a thread, the channel it's in. */
  async getChannel(
    channelId: string,
  ): Promise<{ id: string; type: number; parentId: string | null }> {
    const channel = (await this.#send("GET", `/channels/${channelId}`, {})) as {
      id: string;
      type: number;
      parent_id?: string | null;
    };
    return { id: channel.id, type: channel.type, parentId: channel.parent_id ?? null };
  }

  /**
   * Times a member out until `until`, at most 28 days ahead. Needs Moderate Members and a role
   * above theirs. `refused` is a member Discord doesn't let the bot time out, such as the owner or
   * an administrator; `gone` one who has left.
   */
  async timeOut(
    guildId: string,
    userId: string,
    until: Date,
    reason: string,
  ): Promise<"timed-out" | "refused" | "gone"> {
    try {
      await this.#send("PATCH", `/guilds/${guildId}/members/${userId}`, {
        reason,
        body: { communication_disabled_until: until.toISOString() },
      });
      return "timed-out";
    } catch (error) {
      if (error instanceof DiscordApiError && error.status === 403) return "refused";
      if (error instanceof DiscordApiError && error.status === 404) return "gone";
      throw error;
    }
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
      await (this.options.sleep ?? wait)(Number.isFinite(retryAfter) ? retryAfter * 1000 : 1000);
      return this.#send(method, path, { body, reason }, attempt + 1);
    }
    if (!response.ok) throw new DiscordApiError(response.status, text);
    return text ? JSON.parse(text) : null;
  }
}
