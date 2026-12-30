import { imageDownload } from "@calmlens/chat-kit";

const API = "https://slack.com/api";

/** A Slack Web API call that failed, with Slack's error code, such as `cant_delete_message`. */
export class SlackApiError extends Error {
  constructor(
    readonly method: string,
    readonly code: string,
  ) {
    super(`Slack answered ${method} with ${code}`);
    this.name = "SlackApiError";
  }
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** A file shared in a message, as Slack's events and API describe it. */
export interface SlackFile {
  id: string;
  name?: string | null;
  mimetype?: string;
  url_private?: string;
  size?: number;
  /** A file kept outside Slack: its URL isn't Slack's and must never get a token. */
  is_external?: boolean;
  /** `check_file_info`: the event leaves the file's details out (Slack Connect channels). */
  file_access?: string;
}

/**
 * The Slack Web API calls the bot makes, each retried once after a rate limit. Slack lets a bot
 * delete only its own messages, so deletions use the token of a workspace admin (`userToken`).
 */
export class SlackApi {
  constructor(
    private readonly options: {
      botToken: string;
      userToken: string;
      baseUrl?: string;
      fetch?: typeof fetch;
      sleep?: (ms: number) => Promise<void>;
    },
  ) {}

  /** Deletes a message, as the admin. `false` when it was already gone. */
  deleteMessage(channel: string, ts: string): Promise<boolean> {
    return this.#unless(["message_not_found"], () =>
      this.#call("chat.delete", { channel, ts }, this.options.userToken),
    );
  }

  /**
   * Deletes a file, as the admin: deleting the message that shared it leaves it in the workspace.
   * `false` when it was already gone.
   */
  deleteFile(file: string): Promise<boolean> {
    return this.#unless(["file_not_found", "file_deleted"], () =>
      this.#call("files.delete", { file }, this.options.userToken),
    );
  }

  /** Posts a message to a channel the bot is in. */
  async postMessage(channel: string, text: string): Promise<void> {
    await this.#call("chat.postMessage", {
      channel,
      text,
      unfurl_links: "false",
      unfurl_media: "false",
    });
  }

  /** Whether a member is one of the workspace's admins or owners. */
  async isAdmin(user: string): Promise<boolean> {
    const answer = (await this.#call("users.info", { user })) as {
      user?: { is_admin?: boolean; is_owner?: boolean; deleted?: boolean };
    };
    return !answer.user?.deleted && Boolean(answer.user?.is_admin || answer.user?.is_owner);
  }

  /** The workspace's address, such as `https://example.slack.com/`, and whose token deletes. */
  async whoDeletes(): Promise<{ workspaceUrl: string; userId: string }> {
    const answer = (await this.#call("auth.test", {}, this.options.userToken)) as {
      url: string;
      user_id: string;
    };
    return { workspaceUrl: answer.url, userId: answer.user_id };
  }

  async getFile(file: string): Promise<SlackFile> {
    return ((await this.#call("files.info", { file })) as { file: SlackFile }).file;
  }

  /** The files of a message already posted. */
  async getMessageFiles(
    channel: string,
    ts: string,
    threadTs: string | null,
  ): Promise<SlackFile[]> {
    const messages = await this.#unlessMissing(() =>
      this.#call("conversations.replies", {
        channel,
        ts: threadTs ?? ts,
        oldest: ts,
        latest: ts,
        inclusive: "true",
        limit: "2",
      }),
    );
    return messages.find((message) => message.ts === ts)?.files ?? [];
  }

  /** Reads a file's content with the bot's token, which is only ever sent to Slack. */
  async readFile(url: string, signal: AbortSignal) {
    const { protocol, hostname, origin } = new URL(url);
    const isSlack =
      (protocol === "https:" && (hostname === "slack.com" || hostname.endsWith(".slack.com"))) ||
      (this.options.baseUrl !== undefined && origin === new URL(this.options.baseUrl).origin);
    if (!isSlack) throw new Error(`Not a Slack file: ${hostname}`);
    const response = await this.#fetch(url, {
      headers: { Authorization: `Bearer ${this.options.botToken}` },
      signal,
    });
    const type = response.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
    // Without access Slack answers with its sign-in page rather than an error.
    if (!response.ok || !response.body || type === "text/html") {
      await response.body?.cancel();
      throw new Error(`Slack answered ${response.status} (${type}) for a file`);
    }
    return imageDownload(response, type);
  }

  #fetch(url: string, init: RequestInit) {
    return (this.options.fetch ?? fetch)(url, init);
  }

  async #unless(codes: string[], call: () => Promise<unknown>): Promise<boolean> {
    try {
      await call();
      return true;
    } catch (error) {
      if (error instanceof SlackApiError && codes.includes(error.code)) return false;
      throw error;
    }
  }

  async #unlessMissing(
    call: () => Promise<unknown>,
  ): Promise<{ ts: string; files?: SlackFile[] }[]> {
    try {
      return (
        ((await call()) as { messages?: { ts: string; files?: SlackFile[] }[] }).messages ?? []
      );
    } catch (error) {
      if (error instanceof SlackApiError && error.code === "thread_not_found") return [];
      throw error;
    }
  }

  async #call(
    method: string,
    params: Record<string, string>,
    token = this.options.botToken,
    attempt = 0,
  ): Promise<unknown> {
    const response = await this.#fetch(`${this.options.baseUrl ?? API}/${method}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams(params).toString(),
    });
    if (response.status === 429) {
      await response.body?.cancel();
      const seconds = Number(response.headers.get("retry-after") ?? "1");
      // A long wait is left to the caller's own retry.
      if (attempt > 0 || seconds > 10) throw new SlackApiError(method, "ratelimited");
      await (this.options.sleep ?? wait)((Number.isFinite(seconds) ? seconds : 1) * 1000);
      return this.#call(method, params, token, attempt + 1);
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new SlackApiError(method, `http_${response.status}`);
    }
    const answer = (await response.json()) as { ok: boolean; error?: string };
    if (!answer.ok) throw new SlackApiError(method, answer.error ?? "unknown_error");
    return answer;
  }
}
