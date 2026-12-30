import { imageDownload } from "@calmlens/chat-kit";

/** Sendbird's two kinds of channel, as its Platform API paths name them. */
export type ChannelType = "group_channels" | "open_channels";

/** A Platform API request that failed, with Sendbird's status and answer. */
export class SendbirdApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
  ) {
    super(`Sendbird answered ${status}: ${body.slice(0, 200)}`);
    this.name = "SendbirdApiError";
  }
}

/** The few Sendbird Platform API calls the integration makes. */
export class SendbirdApi {
  constructor(
    private readonly options: { baseUrl: string; apiToken: string; fetch?: typeof fetch },
  ) {}

  /** Deletes a message, with any file it carries. */
  deleteMessage(channelType: ChannelType, channelUrl: string, messageId: string | number) {
    return this.#send(
      "DELETE",
      `/${channelType}/${encodeURIComponent(channelUrl)}/messages/${encodeURIComponent(String(messageId))}?delete_files=true`,
    );
  }

  /** Mutes a user in a channel for `seconds`, or permanently with -1. */
  muteUser(
    channelType: ChannelType,
    channelUrl: string,
    input: { userId: string; seconds: number; description: string },
  ) {
    return this.#send("POST", `/${channelType}/${encodeURIComponent(channelUrl)}/mute`, {
      user_id: input.userId,
      seconds: input.seconds,
      description: input.description,
    });
  }

  /**
   * Reads a file Sendbird stores. The API token is sent only to Sendbird's own hosts, which may
   * require it when secure file access is on; other hosts, such as a storage bucket, get none.
   */
  async readFile(url: string, signal: AbortSignal) {
    const host = new URL(url).hostname;
    const response = await (this.options.fetch ?? fetch)(url, {
      signal,
      headers:
        host === "sendbird.com" || host.endsWith(".sendbird.com")
          ? { "Api-Token": this.options.apiToken }
          : {},
    });
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw new SendbirdApiError(response.status, "file download failed");
    }
    return imageDownload(
      response,
      response.headers.get("content-type") ?? "application/octet-stream",
    );
  }

  async #send(method: string, path: string, body?: unknown): Promise<unknown> {
    const response = await (this.options.fetch ?? fetch)(`${this.options.baseUrl}${path}`, {
      method,
      headers: {
        "Api-Token": this.options.apiToken,
        ...(body !== undefined && { "Content-Type": "application/json; charset=utf8" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    if (!response.ok) throw new SendbirdApiError(response.status, text);
    return text ? JSON.parse(text) : null;
  }
}
