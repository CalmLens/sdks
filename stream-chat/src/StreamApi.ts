import { createHmac } from "node:crypto";

const base64Url = (value: string | Buffer): string => Buffer.from(value).toString("base64url");

/** A server-side token for Stream's REST API: an HS256 JWT signed with the app's secret. */
export const serverToken = (secret: string): string => {
  const unsigned = `${base64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${base64Url(
    JSON.stringify({ server: true }),
  )}`;
  return `${unsigned}.${base64Url(createHmac("sha256", secret).update(unsigned).digest())}`;
};

/** A Stream REST request that failed, with Stream's status and answer. */
export class StreamApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
  ) {
    super(`Stream answered ${status}: ${body.slice(0, 200)}`);
    this.name = "StreamApiError";
  }
}

/** The few Stream Chat REST calls the integration makes. */
export class StreamApi {
  readonly #token: string;

  constructor(
    private readonly options: {
      apiKey: string;
      apiSecret: string;
      baseUrl: string;
      fetch?: typeof fetch;
    },
  ) {
    this.#token = serverToken(options.apiSecret);
  }

  /** Flags a message for Stream's review queue, as `userId`. */
  flagMessage(input: {
    messageId: string;
    authorId: string;
    userId: string;
    reason: string;
    custom: Record<string, unknown>;
  }): Promise<unknown> {
    return this.#send("POST", "/api/v2/moderation/flag", {
      entity_type: "stream:chat:v1:message",
      entity_id: input.messageId,
      entity_creator_id: input.authorId,
      user_id: input.userId,
      reason: input.reason,
      custom: input.custom,
    });
  }

  /** Deletes a message: everyone then sees it as deleted. */
  deleteMessage(messageId: string): Promise<unknown> {
    return this.#send("DELETE", `/api/v2/chat/messages/${encodeURIComponent(messageId)}`);
  }

  async #send(method: string, path: string, body?: unknown): Promise<unknown> {
    const url = new URL(path, this.options.baseUrl);
    url.searchParams.set("api_key", this.options.apiKey);
    const response = await (this.options.fetch ?? fetch)(url, {
      method,
      headers: {
        Authorization: this.#token,
        "Stream-Auth-Type": "jwt",
        ...(body !== undefined && { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    if (!response.ok) throw new StreamApiError(response.status, text);
    return text ? JSON.parse(text) : null;
  }
}
