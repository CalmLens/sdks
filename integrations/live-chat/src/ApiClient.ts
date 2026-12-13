import type { OAuthTokens } from "./OAuthTokens.ts";

/** A platform API answered with an error status. */
export class HttpError extends Error {
  constructor(
    readonly method: string,
    readonly url: string,
    readonly status: number,
    readonly body: string,
  ) {
    super(`${method} ${url} failed with ${status}: ${body.slice(0, 300)}`);
    this.name = "HttpError";
  }

  /** The body as JSON, or `null` when it isn't. */
  json(): unknown {
    try {
      return JSON.parse(this.body);
    } catch {
      return null;
    }
  }
}

export interface ApiClientOptions {
  baseUrl: string;
  tokens: Pick<OAuthTokens, "accessToken" | "refresh">;
  /** Headers every request carries besides the token, such as Twitch's `Client-Id`. */
  headers?: Record<string, string>;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  /** Retries of a rate-limited or briefly unavailable request. */
  maxRetries?: number;
  /**
   * How long to wait before retrying a response, in milliseconds, or `null` not to retry it.
   * Defaults to retrying 429 and 503 after `Retry-After`, or one second.
   */
  retryDelay?: (response: Response, body: string) => number | null;
  /** The longest wait before a retry; a longer one fails the request instead. */
  maxRetryDelayMs?: number;
}

export const defaultRetryDelay = (response: Response): number | null => {
  if (response.status !== 429 && response.status !== 503) return null;
  const retryAfter = Number(response.headers.get("Retry-After"));
  return Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 1000;
};

/**
 * A JSON API that takes a bearer user token. A refused token is refreshed and the request sent
 * once more; rate-limited requests wait and retry.
 */
export class ApiClient {
  readonly #options: ApiClientOptions;
  readonly #fetch: typeof fetch;
  readonly #sleep: (ms: number) => Promise<void>;

  constructor(options: ApiClientOptions) {
    this.#options = options;
    this.#fetch = options.fetch ?? fetch;
    this.#sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  /** Sends a request and returns its JSON body, or `null` for an empty one. */
  async request<T = unknown>(
    method: string,
    path: string,
    options: {
      /** An array value repeats its parameter, such as `?id=1&id=2`. */
      query?: Record<string, string | number | readonly (string | number)[] | undefined>;
      body?: unknown;
    } = {},
  ): Promise<T | null> {
    const url = new URL(path, this.#options.baseUrl);
    for (const [key, value] of Object.entries(options.query ?? {})) {
      for (const each of Array.isArray(value) ? value : value === undefined ? [] : [value]) {
        url.searchParams.append(key, String(each));
      }
    }
    const maxRetries = this.#options.maxRetries ?? 2;
    const retryDelay = this.#options.retryDelay ?? defaultRetryDelay;
    let refreshed = false;
    for (let attempt = 0; ; attempt++) {
      const token = await this.#options.tokens.accessToken();
      const response = await this.#fetch(url, {
        method,
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${token}`,
          ...this.#options.headers,
          ...(options.body !== undefined && { "Content-Type": "application/json" }),
        },
        ...(options.body !== undefined && { body: JSON.stringify(options.body) }),
      });
      const text = await response.text();
      if (response.ok) return text ? (JSON.parse(text) as T) : null;
      if (response.status === 401 && !refreshed) {
        refreshed = true;
        await this.#options.tokens.refresh();
        continue;
      }
      const delay = attempt < maxRetries ? retryDelay(response, text) : null;
      if (delay !== null && delay <= (this.#options.maxRetryDelayMs ?? 60_000)) {
        await this.#sleep(Math.max(0, delay));
        continue;
      }
      throw new HttpError(method, url.toString(), response.status, text);
    }
  }
}
