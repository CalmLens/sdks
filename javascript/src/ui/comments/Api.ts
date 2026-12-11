// The comments widget's browser API client: every request under `/v1/comment-sites/:siteId`, sent
// without an API key (the site's origins are checked instead) and with the commenter's session
// where one is needed.

import type {
  Commenter,
  CommenterExport,
  CommenterSession,
  CommentSort,
  WidgetComment,
  WidgetCommentPage,
} from "../../contract/Comments";
import {
  COMMENT_WIDGET_TURNSTILE_HEADER,
  type CommentLiveMessage,
  commentWidgetPaths,
} from "../../contract/CommentWidgetApi";
import {
  HUMAN_PASS_HEADER,
  type HumanCheckRequiredDetails,
  type HumanPass,
} from "../../contract/HumanCheck";

export type {
  Commenter,
  CommenterExport,
  CommenterSession,
  CommentLiveMessage,
  CommentSort,
  WidgetComment,
  WidgetCommentPage,
};

/** The API's default base URL; the widget paths start with its `/v1`. */
export const DEFAULT_COMMENTS_BASE_URL = "https://api.calmlens.com/v1";

/** Counts asked for in one request, as the API allows. */
export const COMMENT_COUNTS_MAX_THREADS = 50;

/** An API refusal, with its error code (such as `comment-thread/closed`) and HTTP status. */
export class CommentsApiError extends Error {
  readonly code: string;
  readonly status: number | undefined;
  /** The refusal's details, such as `{ mode, action }` for `human-check/required`. */
  readonly details: unknown;
  constructor(code: string, message: string, status?: number, details?: unknown) {
    super(message);
    this.name = "CommentsApiError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

/** The human check a `human-check/required` refusal asks for, if it is one. */
export const humanCheckRequired = (error: unknown): HumanCheckRequiredDetails | undefined => {
  if (!(error instanceof CommentsApiError) || error.code !== "human-check/required") return;
  const details = error.details as Partial<HumanCheckRequiredDetails> | undefined;
  return details?.mode && details.action ? (details as HumanCheckRequiredDetails) : undefined;
};

/** The part of `fetch` the widget calls. */
export type CommentsFetch = (url: string, init: RequestInit) => Promise<Response>;

export interface CommentsApiOptions {
  siteId: string;
  /** The API's base URL, `https://api.calmlens.com/v1` by default. */
  baseUrl?: string;
  /** The `fetch` to call, such as a test's. Defaults to the global one. */
  fetch?: CommentsFetch;
}

/** The API's origin: the base URL without its `/v1`, which the widget paths include. */
const apiOrigin = (baseUrl: string) => baseUrl.replace(/\/+$/, "").replace(/\/v1$/, "");

export class CommentsApi {
  readonly siteId: string;
  readonly origin: string;
  readonly paths: ReturnType<typeof commentWidgetPaths>;
  /** The commenter's session token, sent as `Authorization: Bearer`. */
  session: string | undefined;
  /** The commenter's human pass, sent with each new comment until it expires. */
  humanPass: HumanPass | undefined;
  readonly #fetch: CommentsFetch;

  constructor(options: CommentsApiOptions) {
    this.siteId = options.siteId;
    this.origin = apiOrigin(options.baseUrl ?? DEFAULT_COMMENTS_BASE_URL);
    this.paths = commentWidgetPaths(options.siteId);
    this.#fetch = options.fetch ?? ((url, init) => globalThis.fetch(url, init));
  }

  async #request<T>(
    method: string,
    path: string,
    options: {
      query?: [string, string][];
      body?: unknown;
      headers?: Record<string, string>;
      session?: boolean;
    } = {},
  ): Promise<T> {
    // Built by hand rather than with `URL`, whose query support React Native lacks.
    const query = (options.query ?? [])
      .map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`)
      .join("&");
    const url = `${this.origin}${path}${query ? `?${query}` : ""}`;
    const headers: Record<string, string> = { ...options.headers };
    if (options.body !== undefined) headers["content-type"] = "application/json";
    if (options.session && this.session) headers.authorization = `Bearer ${this.session}`;
    let response: Response;
    try {
      response = await this.#fetch(url, {
        method,
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
      });
    } catch (error) {
      throw new CommentsApiError(
        "sdk/network-error",
        error instanceof Error ? error.message : String(error),
      );
    }
    const text = await response.text();
    let data: unknown;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = undefined;
    }
    if (!response.ok) {
      const payload = data as { code?: unknown; message?: unknown; details?: unknown } | undefined;
      throw new CommentsApiError(
        typeof payload?.code === "string" ? payload.code : "sdk/http-error",
        typeof payload?.message === "string" ? payload.message : `HTTP ${response.status}`,
        response.status,
        payload?.details,
      );
    }
    return data as T;
  }

  /** A page of a thread's comments, or of one comment's replies with `parentId`. */
  listComments(options: {
    thread: string;
    sort?: CommentSort;
    cursor?: string | null;
    parentId?: string;
  }): Promise<WidgetCommentPage> {
    const query: [string, string][] = [["thread", options.thread]];
    if (options.sort) query.push(["sort", options.sort]);
    if (options.cursor) query.push(["cursor", options.cursor]);
    if (options.parentId) query.push(["parentId", options.parentId]);
    return this.#request("GET", this.paths.comments, { query, session: true });
  }

  postComment(body: {
    thread: { key: string; url?: string; title?: string };
    parentId?: string;
    body: string;
  }): Promise<WidgetComment> {
    const pass =
      this.humanPass && this.humanPass.expiresAt > Date.now() ? this.humanPass : undefined;
    return this.#request("POST", this.paths.comments, {
      body,
      session: true,
      headers: pass ? { [HUMAN_PASS_HEADER]: pass.pass } : {},
    });
  }

  /** Whether the commenter holds a pass that lasts at least another minute. */
  hasHumanPass(): boolean {
    return Boolean(this.humanPass && this.humanPass.expiresAt > Date.now() + 60_000);
  }

  /** Exchanges a human check's token for a pass that covers the commenter's next comments. */
  async createHumanPass(turnstileToken: string): Promise<HumanPass> {
    this.humanPass = await this.#request<HumanPass>("POST", this.paths.humanCheck, {
      session: true,
      headers: turnstileToken ? { [COMMENT_WIDGET_TURNSTILE_HEADER]: turnstileToken } : {},
    });
    return this.humanPass;
  }

  editComment(commentId: string, body: string): Promise<WidgetComment> {
    return this.#request("PATCH", this.paths.comment(commentId), {
      body: { body },
      session: true,
    });
  }

  deleteComment(commentId: string): Promise<void> {
    return this.#request("DELETE", this.paths.comment(commentId), { session: true });
  }

  setLike(commentId: string, liked: boolean): Promise<{ likes: number; liked: boolean }> {
    return this.#request(liked ? "PUT" : "DELETE", this.paths.like(commentId), { session: true });
  }

  reportComment(commentId: string, reason?: string): Promise<void> {
    return this.#request("POST", this.paths.report(commentId), {
      body: reason ? { reason } : {},
      session: true,
    });
  }

  /** Comment counts by thread key, asking for up to 50 threads a request. */
  async countComments(threads: readonly string[]): Promise<Record<string, number>> {
    const keys = [...new Set(threads)];
    const counts: Record<string, number> = {};
    for (let start = 0; start < keys.length; start += COMMENT_COUNTS_MAX_THREADS) {
      const batch = keys.slice(start, start + COMMENT_COUNTS_MAX_THREADS);
      const result = await this.#request<{ counts: Record<string, number> }>(
        "GET",
        this.paths.counts,
        { query: batch.map((key) => ["thread", key]) },
      );
      Object.assign(counts, result.counts);
    }
    return counts;
  }

  /** The live connection's URL for a thread, as a WebSocket URL. */
  liveUrl(thread: string): string {
    const url = new URL(`${this.origin}${this.paths.live}`);
    url.searchParams.set("thread", thread);
    url.protocol = url.protocol === "http:" ? "ws:" : "wss:";
    return url.href;
  }

  signInWithToken(token: string): Promise<CommenterSession> {
    return this.#request("POST", this.paths.ssoSession, { body: { token } });
  }

  /**
   * Updates the signed-in reader's name and picture from a newer sign-in token for the same user,
   * keeping the session.
   */
  syncProfile(token: string): Promise<Commenter> {
    return this.#request("POST", this.paths.ssoProfile, { body: { token }, session: true });
  }

  sendEmailCode(email: string, turnstileToken?: string): Promise<void> {
    return this.#request("POST", this.paths.emailCode, {
      body: { email },
      headers: turnstileToken ? { [COMMENT_WIDGET_TURNSTILE_HEADER]: turnstileToken } : {},
    });
  }

  signInWithEmail(body: { email: string; code: string; name?: string }): Promise<CommenterSession> {
    return this.#request("POST", this.paths.emailSession, { body });
  }

  /** Signs the reader out on the server, ending every session they hold. */
  endSession(session = this.session): Promise<void> {
    return this.#request("DELETE", this.paths.currentSession, {
      headers: session ? { authorization: `Bearer ${session}` } : {},
    });
  }

  getMe(): Promise<Commenter> {
    return this.#request("GET", this.paths.me, { session: true });
  }

  exportMe(): Promise<CommenterExport> {
    return this.#request("GET", this.paths.meExport, { session: true });
  }

  deleteMe(): Promise<void> {
    return this.#request("DELETE", this.paths.me, { session: true });
  }

  /** An upload token for one picture through the site's avatar uploader. */
  avatarUploadToken(): Promise<{ token: string; uploaderId: string; expiresAt: number }> {
    return this.#request("POST", this.paths.avatarUploadToken, { session: true });
  }

  /** Makes a picture uploaded with `avatarUploadToken` the commenter's picture. */
  setAvatar(assetId: string): Promise<Commenter> {
    return this.#request("PUT", this.paths.avatar, { body: { assetId }, session: true });
  }

  /** Removes the commenter's picture. */
  deleteAvatar(): Promise<Commenter> {
    return this.#request("DELETE", this.paths.avatar, { session: true });
  }
}

/**
 * Comment counts for an article list, by thread key: `{ "article-1842": 12 }`. Threads nobody
 * has commented on count 0. Each call counts as thread loads for the site's project.
 */
export const getCommentCounts = async (
  options: CommentsApiOptions & { threads: readonly string[] },
): Promise<Record<string, number>> => {
  const counts = await new CommentsApi(options).countComments(options.threads);
  return Object.fromEntries(options.threads.map((key) => [key, counts[key] ?? 0]));
};
