// The comments widget's browser API client: every request under `/v1/discussions/:projectId`, sent
// without an API key (the project's origins are checked instead) and with the author's session
// where one is needed.

import type { WidgetAuthor, WidgetAuthorExport, WidgetAuthorSession } from "../../contract/Author";
import type {
  DiscussionSort,
  DiscussionThreadSort,
  PostRating,
  RatingSummary,
  WidgetPost,
  WidgetPostPage,
} from "../../contract/Discussions";
import {
  DISCUSSION_PAGE_PASS_HEADER,
  DISCUSSION_PAGE_PASS_PROTOCOL,
  DISCUSSION_WIDGET_TURNSTILE_HEADER,
  type DiscussionLiveMessage,
  discussionWidgetPaths,
} from "../../contract/DiscussionWidgetApi";
import {
  HUMAN_PASS_HEADER,
  type HumanCheckRequiredDetails,
  type HumanPass,
} from "../../contract/HumanCheck";

export type {
  DiscussionLiveMessage,
  DiscussionSort,
  DiscussionThreadSort,
  PostRating,
  RatingSummary,
  WidgetAuthor,
  WidgetAuthorExport,
  WidgetAuthorSession,
  WidgetPost,
  WidgetPostPage,
};

const EMPTY_RATING_SUMMARY: RatingSummary = {
  count: 0,
  average: 0,
  counts: { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 },
};

/** The API's default base URL; the widget paths start with its `/v1`. */
export const DEFAULT_COMMENTS_BASE_URL = "https://api.calmlens.com/v1";

/**
 * Where the "Comments by CalmLens" link under a thread goes, when the thread says to show it. The tag
 * names the widget, and nothing about the site it is on.
 */
export const COMMENTS_BRANDING_URL = "https://calmlens.com/comments?utm_source=comments-widget";

/** Where the "Reviews by CalmLens" link under a reviews widget goes. */
export const REVIEWS_BRANDING_URL = "https://calmlens.com/reviews?utm_source=reviews-widget";

/** Counts asked for in one request, as the API allows. */
export const COMMENT_COUNTS_MAX_THREADS = 50;

/** An API refusal, with its error code (such as `thread/closed`) and HTTP status. */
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

  toJSON(): {
    name: string;
    message: string;
    code: string;
    status: number | undefined;
    details: unknown;
  } {
    return {
      name: this.name,
      message: this.message,
      code: this.code,
      status: this.status,
      details: this.details,
    };
  }
}

/** The human check a `human-check/required` refusal asks for, if it is one. */
export const humanCheckRequired = (error: unknown): HumanCheckRequiredDetails | undefined => {
  if (!(error instanceof CommentsApiError) || error.code !== "human-check/required") return;
  const details = error.details as Partial<HumanCheckRequiredDetails> | undefined;
  return details?.mode && details.action ? (details as HumanCheckRequiredDetails) : undefined;
};

/** A page pass (`clct_…`), or a function that gets a new one from your server when the last runs out. */
export type PagePassSource = string | (() => string | Promise<string>);

/** Less than the shortest time a pass usually lasts, so a live connection isn't opened with an old one. */
const PAGE_PASS_FRESH_MS = 5 * 60_000;

/** The part of `fetch` the widget calls. */
export type CommentsFetch = (url: string, init: RequestInit) => Promise<Response>;

export interface CommentsApiOptions {
  projectId: string;
  namespace?: string;
  /** The API's base URL, `https://api.calmlens.com/v1` by default. */
  baseUrl?: string;
  /**
   * Optional `Origin` header sent on server-side requests (e.g. for SSR initial page fetches),
   * avoiding manual `fetch` wrappers.
   */
  origin?: string;
  /**
   * Opens the thread to this page though its origin isn't one of the project's: a client token your
   * server signed with `thread`.
   */
  pagePass?: PagePassSource;
  /** The `fetch` to call, such as a test's. Defaults to the global one. */
  fetch?: CommentsFetch;
  /**
   * How long one request may take before it fails with `sdk/timeout`, 15 seconds by default.
   * Reads that time out, fail on the network or get a 502, 503 or 504 are tried twice more.
   */
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 15_000;
/** The waits before a read's second and third tries. */
const READ_RETRY_DELAYS_MS = [400, 1_200];
const RETRIED_STATUSES = new Set([502, 503, 504]);

interface RequestOptions {
  query?: [string, string][];
  body?: unknown;
  headers?: Record<string, string>;
  session?: boolean;
  signal?: AbortSignal;
}

const abortableSleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new CommentsApiError("sdk/cancelled", "The request was cancelled"));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(new CommentsApiError("sdk/cancelled", "The request was cancelled"));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });

/** The API's origin: the base URL without its `/v1`, which the widget paths include. */
const apiOrigin = (baseUrl: string) => baseUrl.replace(/\/+$/, "").replace(/\/v1$/, "");

export class CommentsApi {
  readonly projectId: string;
  readonly namespace?: string;
  readonly origin: string;
  readonly paths: ReturnType<typeof discussionWidgetPaths>;
  /** The author's session token, sent as `Authorization: Bearer`. */
  session: string | undefined;
  /** The author's human pass, sent with each new post until it expires. */
  humanPass: HumanPass | undefined;
  readonly #fetch: CommentsFetch;
  readonly #timeoutMs: number;
  readonly #originHeader: string | undefined;
  #pagePassSource: PagePassSource | undefined;
  #pagePass: { token: Promise<string>; at: number } | undefined;

  constructor(options: CommentsApiOptions) {
    this.projectId = options.projectId;
    this.namespace = options.namespace;
    this.origin = apiOrigin(options.baseUrl ?? DEFAULT_COMMENTS_BASE_URL);
    this.paths = discussionWidgetPaths(options.projectId);
    this.#fetch = options.fetch ?? ((url, init) => globalThis.fetch(url, init));
    this.#timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.#originHeader = options.origin;
    this.#pagePassSource = options.pagePass;
  }

  /** Takes the page's newest pass, or where to get one. */
  setPagePass(source: PagePassSource | undefined): void {
    this.#pagePassSource = source;
  }

  /** The page's pass: the one it has, or a new one once that is older than `maxAgeMs`. */
  async #readPagePass(maxAgeMs = Number.POSITIVE_INFINITY): Promise<string | undefined> {
    const source = this.#pagePassSource;
    if (typeof source !== "function") return source;
    if (!this.#pagePass || Date.now() - this.#pagePass.at > maxAgeMs) {
      const held = { token: Promise.resolve().then(source), at: Date.now() };
      this.#pagePass = held;
      held.token.catch(() => {
        if (this.#pagePass === held) this.#pagePass = undefined;
      });
    }
    return this.#pagePass.token;
  }

  /** What a live connection offers so the page's pass is checked, if it has one. */
  get livePassProtocols(): (() => Promise<string[]>) | undefined {
    if (!this.#pagePassSource) return undefined;
    return async () => [
      DISCUSSION_PAGE_PASS_PROTOCOL,
      (await this.#readPagePass(PAGE_PASS_FRESH_MS)) ?? "",
    ];
  }

  /** Sends a request; a read that fails for a reason that may pass is tried again. */
  async #request<T>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
    const delays = method === "GET" ? READ_RETRY_DELAYS_MS : [];
    let passRenewed = false;
    for (let attempt = 0; ; attempt++) {
      if (options.signal?.aborted) {
        throw new CommentsApiError("sdk/cancelled", "The request was cancelled");
      }
      try {
        return await this.#send<T>(method, path, options);
      } catch (error) {
        if (options.signal?.aborted) {
          throw new CommentsApiError("sdk/cancelled", "The request was cancelled");
        }
        // Refused before anything was done, so any request can be sent again with a new pass.
        if (
          !passRenewed &&
          typeof this.#pagePassSource === "function" &&
          error instanceof CommentsApiError &&
          error.code === "client-token/expired"
        ) {
          passRenewed = true;
          this.#pagePass = undefined;
          attempt--;
          continue;
        }
        const transient =
          error instanceof CommentsApiError &&
          (error.code === "sdk/network-error" ||
            error.code === "sdk/timeout" ||
            RETRIED_STATUSES.has(error.status ?? 0));
        const delay = delays[attempt];
        if (!transient || delay === undefined) throw error;
        await abortableSleep(delay, options.signal);
      }
    }
  }

  async #send<T>(method: string, path: string, options: RequestOptions): Promise<T> {
    // Built by hand rather than with `URL`, whose query support React Native lacks.
    const query = (options.query ?? [])
      .map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`)
      .join("&");
    const url = `${this.origin}${path}${query ? `?${query}` : ""}`;
    const headers: Record<string, string> = { ...options.headers };
    if (this.#originHeader && !headers.origin && !headers.Origin) {
      headers.origin = this.#originHeader;
    }
    if (options.body !== undefined) headers["content-type"] = "application/json";
    if (options.session && this.session) headers.authorization = `Bearer ${this.session}`;
    const pagePass = await this.#readPagePass();
    if (pagePass) headers[DISCUSSION_PAGE_PASS_HEADER] = pagePass;
    const controller = new AbortController();
    if (options.signal?.aborted) {
      throw new CommentsApiError("sdk/cancelled", "The request was cancelled");
    }
    const onCallerAbort = () => controller.abort();
    options.signal?.addEventListener("abort", onCallerAbort, { once: true });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new CommentsApiError("sdk/timeout", "The request took too long"));
      }, this.#timeoutMs);
    });
    let response: Response;
    let text: string;
    try {
      response = await Promise.race([
        this.#fetch(url, {
          method,
          headers,
          body: options.body === undefined ? undefined : JSON.stringify(options.body),
          signal: controller.signal,
        }),
        timedOut,
      ]);
      text = await Promise.race([response.text(), timedOut]);
    } catch (error) {
      if (error instanceof CommentsApiError) throw error;
      if (options.signal?.aborted) {
        throw new CommentsApiError("sdk/cancelled", "The request was cancelled");
      }
      throw new CommentsApiError(
        "sdk/network-error",
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onCallerAbort);
    }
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

  /** A page of a thread's posts, or of one post's replies with `parentId`. */
  listComments(options: {
    thread: string;
    sort?: DiscussionThreadSort;
    rating?: PostRating;
    withMedia?: boolean;
    verified?: boolean;
    cursor?: string | null;
    parentId?: string;
    signal?: AbortSignal;
  }): Promise<WidgetPostPage> {
    const query: [string, string][] = [["thread", options.thread]];
    if (this.namespace) query.push(["namespace", this.namespace]);
    if (options.sort) query.push(["sort", options.sort]);
    if (options.rating !== undefined) query.push(["rating", String(options.rating)]);
    if (options.withMedia) query.push(["withMedia", "true"]);
    if (options.verified) query.push(["verified", "true"]);
    if (options.cursor) query.push(["cursor", options.cursor]);
    if (options.parentId) query.push(["parentId", options.parentId]);
    return this.#request("GET", this.paths.posts, { query, session: true, signal: options.signal });
  }

  postComment(
    body: {
      thread: {
        key: string;
        namespace?: string;
        url?: string;
        title?: string;
        /** Only post in a private thread that already exists. */
        visibility?: "private";
      };
      parentId?: string;
      body: string;
      /** Optional headline for a top-level review post. */
      title?: string;
      /** Star rating (1–5) for a top-level review post. */
      rating?: PostRating;
      /** The bundle `startAttachments` returned, once its pictures and videos have uploaded. */
      bundleId?: string;
    },
    options: { signal?: AbortSignal } = {},
  ): Promise<WidgetPost> {
    const pass =
      this.humanPass && this.humanPass.expiresAt > Date.now() ? this.humanPass : undefined;
    return this.#request("POST", this.paths.posts, {
      body: this.namespace
        ? { ...body, thread: { ...body.thread, namespace: this.namespace } }
        : body,
      session: true,
      signal: options.signal,
      headers: pass ? { [HUMAN_PASS_HEADER]: pass.pass } : {},
    });
  }

  /** Whether the author holds a pass that lasts at least another minute. */
  hasHumanPass(): boolean {
    return Boolean(this.humanPass && this.humanPass.expiresAt > Date.now() + 60_000);
  }

  /** Exchanges a human check's token for a pass that covers the author's next posts. */
  async createHumanPass(
    turnstileToken: string,
    options: { signal?: AbortSignal } = {},
  ): Promise<HumanPass> {
    this.humanPass = await this.#request<HumanPass>("POST", this.paths.humanCheck, {
      session: true,
      signal: options.signal,
      body: { action: "discussion-post" },
      headers: turnstileToken ? { [DISCUSSION_WIDGET_TURNSTILE_HEADER]: turnstileToken } : {},
    });
    return this.humanPass;
  }

  /** One post in full, which opens a private thread's covered post. */
  getComment(postId: string, options: { signal?: AbortSignal } = {}): Promise<WidgetPost> {
    return this.#request("GET", this.paths.post(postId), {
      session: true,
      signal: options.signal,
    });
  }

  editComment(
    postId: string,
    body: string,
    options: { title?: string | null; rating?: PostRating; signal?: AbortSignal } = {},
  ): Promise<WidgetPost> {
    return this.#request("PATCH", this.paths.post(postId), {
      body: {
        body,
        ...(options.title !== undefined ? { title: options.title } : {}),
        ...(options.rating !== undefined ? { rating: options.rating } : {}),
      },
      session: true,
      signal: options.signal,
    });
  }

  deleteComment(postId: string, options: { signal?: AbortSignal } = {}): Promise<void> {
    return this.#request("DELETE", this.paths.post(postId), {
      session: true,
      signal: options.signal,
    });
  }

  setLike(
    postId: string,
    liked: boolean,
    options: { signal?: AbortSignal } = {},
  ): Promise<{ likes: number; liked: boolean }> {
    return this.#request(liked ? "PUT" : "DELETE", this.paths.like(postId), {
      session: true,
      signal: options.signal,
    });
  }

  reportComment(
    postId: string,
    reason?: string,
    options: { signal?: AbortSignal } = {},
  ): Promise<void> {
    return this.#request("POST", this.paths.report(postId), {
      body: reason ? { reason } : {},
      session: true,
      signal: options.signal,
    });
  }

  /** Comment counts by thread key, asking for up to 50 threads a request. */
  async countComments(
    threads: readonly string[],
    options: { signal?: AbortSignal } = {},
  ): Promise<Record<string, number>> {
    const { counts } = await this.countThreads(threads, options);
    return counts;
  }

  /** Comment counts and rating summaries by thread key, asking for up to 50 threads a request. */
  async countThreads(
    threads: readonly string[],
    options: { signal?: AbortSignal } = {},
  ): Promise<{ counts: Record<string, number>; ratings: Record<string, RatingSummary> }> {
    const keys = [...new Set(threads)];
    const counts: Record<string, number> = {};
    const ratings: Record<string, RatingSummary> = {};
    for (let start = 0; start < keys.length; start += COMMENT_COUNTS_MAX_THREADS) {
      const batch = keys.slice(start, start + COMMENT_COUNTS_MAX_THREADS);
      const result = await this.#request<{
        counts: Record<string, number>;
        ratings?: Record<string, RatingSummary>;
      }>("GET", this.paths.counts, {
        signal: options.signal,
        query: [
          ...batch.map((key): [string, string] => ["thread", key]),
          ...(this.namespace ? [["namespace", this.namespace] as [string, string]] : []),
        ],
      });
      Object.assign(counts, result.counts);
      if (result.ratings) Object.assign(ratings, result.ratings);
    }
    return { counts, ratings };
  }

  /** The live connection's URL for a thread, as a WebSocket URL. */
  liveUrl(thread: string): string {
    const url = new URL(`${this.origin}${this.paths.live}`);
    url.searchParams.set("thread", thread);
    if (this.namespace) url.searchParams.set("namespace", this.namespace);
    url.protocol = url.protocol === "http:" ? "ws:" : "wss:";
    return url.href;
  }

  /**
   * Signs in with an author token. `silent` says the reader didn't ask to, such as a sign-in when
   * the page loads: it is refused with `author/erased` for a reader whose profile was deleted.
   */
  signInWithToken(
    token: string,
    options: { silent?: boolean; signal?: AbortSignal } = {},
  ): Promise<WidgetAuthorSession> {
    return this.#request("POST", this.paths.ssoSession, {
      body: { token, ...(options.silent ? { silent: true } : {}) },
      signal: options.signal,
    });
  }

  /**
   * Updates the signed-in reader's name and picture from a newer sign-in token for the same user,
   * keeping the session.
   */
  syncProfile(token: string, options: { signal?: AbortSignal } = {}): Promise<WidgetAuthor> {
    return this.#request("POST", this.paths.ssoProfile, {
      body: { token },
      session: true,
      signal: options.signal,
    });
  }

  sendEmailCode(
    email: string,
    turnstileToken?: string,
    options: { signal?: AbortSignal } = {},
  ): Promise<void> {
    return this.#request("POST", this.paths.emailCode, {
      body: { email },
      signal: options.signal,
      headers: turnstileToken ? { [DISCUSSION_WIDGET_TURNSTILE_HEADER]: turnstileToken } : {},
    });
  }

  signInWithEmail(
    body: {
      email: string;
      code: string;
      name?: string;
    },
    options: { signal?: AbortSignal } = {},
  ): Promise<WidgetAuthorSession> {
    return this.#request("POST", this.paths.emailSession, { body, signal: options.signal });
  }

  /** Signs the reader out on the server, ending every session they hold. */
  async endSession(session = this.session): Promise<void> {
    try {
      await this.#request("DELETE", this.paths.currentSession, {
        headers: session ? { authorization: `Bearer ${session}` } : {},
      });
    } catch (error) {
      // Already revoked or expired: the session is already ended.
      if (error instanceof CommentsApiError && error.status === 401) return;
      throw error;
    }
  }

  getMe(options: { signal?: AbortSignal } = {}): Promise<WidgetAuthor> {
    return this.#request("GET", this.paths.me, { session: true, signal: options.signal });
  }

  updateMe(
    body: { name?: string; replyEmails?: boolean },
    options: { signal?: AbortSignal } = {},
  ): Promise<WidgetAuthor> {
    return this.#request("PATCH", this.paths.me, {
      body,
      session: true,
      signal: options.signal,
    });
  }

  exportMe(options: { signal?: AbortSignal } = {}): Promise<WidgetAuthorExport> {
    return this.#request("GET", this.paths.meExport, { session: true, signal: options.signal });
  }

  deleteMe(options: { signal?: AbortSignal } = {}): Promise<void> {
    return this.#request("DELETE", this.paths.me, { session: true, signal: options.signal });
  }

  /**
   * Starts a post's pictures and videos: a bundle they upload into, through the project's
   * attachment uploader, with one upload token per file. Post with the bundle's ID. Name the
   * `thread` when it's private, so the files are too.
   */
  startAttachments(options: { thread?: string; signal?: AbortSignal } = {}): Promise<{
    bundleId: string;
    uploaderId: string;
    tokens: string[];
    expiresAt: number;
  }> {
    const { thread } = options;
    return this.#request("POST", this.paths.postAttachments, {
      ...(thread !== undefined && {
        body: {
          thread: { key: thread, ...(this.namespace && { namespace: this.namespace }) },
        },
      }),
      session: true,
      signal: options.signal,
    });
  }

  /** An upload token for one picture through the project's avatar uploader. */
  avatarUploadToken(
    options: { signal?: AbortSignal } = {},
  ): Promise<{ token: string; uploaderId: string; expiresAt: number }> {
    return this.#request("POST", this.paths.avatarUploadToken, {
      session: true,
      signal: options.signal,
    });
  }

  /** Makes a picture uploaded with `avatarUploadToken` the author's picture. */
  setAvatar(assetId: string, options: { signal?: AbortSignal } = {}): Promise<WidgetAuthor> {
    return this.#request("PUT", this.paths.avatar, {
      body: { assetId },
      session: true,
      signal: options.signal,
    });
  }

  /** Removes the author's picture. */
  deleteAvatar(options: { signal?: AbortSignal } = {}): Promise<WidgetAuthor> {
    return this.#request("DELETE", this.paths.avatar, { session: true, signal: options.signal });
  }
}

/** Logs a thread-load or SSO failure and forwards it as a `CommentsApiError` to `onLoadError`. */
export const reportWidgetLoadError = (
  error: unknown,
  context: "couldn't load" | "sign-in failed",
  onLoadError?: (error: CommentsApiError) => void,
  widgetName = "comments",
): CommentsApiError => {
  const failure =
    error instanceof CommentsApiError
      ? error
      : new CommentsApiError("sdk/network-error", String(error));
  console.warn(`CalmLens ${widgetName} ${context}: ${failure.code}. ${failure.message}`);
  onLoadError?.(failure);
  return failure;
};

/**
 * Comment counts for an article list, by thread key: `{ "article-1842": 12 }`. Threads nobody
 * has commented on count 0. Each call counts as thread loads for the project.
 */
export const getCommentCounts = async (
  options: CommentsApiOptions & { threads: readonly string[] },
): Promise<Record<string, number>> => {
  const counts = await new CommentsApi(options).countComments(options.threads);
  return Object.fromEntries(options.threads.map((key) => [key, counts[key] ?? 0]));
};

/**
 * Rating summaries for a product or listing grid, by thread key. Defaults `namespace` to
 * `"reviews"`. Each call counts as thread loads for the project.
 */
export const getReviewSummaries = async (
  options: CommentsApiOptions & { threads: readonly string[] },
): Promise<Record<string, RatingSummary>> => {
  const { ratings } = await new CommentsApi({
    ...options,
    namespace: options.namespace ?? "reviews",
  }).countThreads(options.threads);
  return Object.fromEntries(
    options.threads.map((key) => [key, ratings[key] ?? EMPTY_RATING_SUMMARY]),
  );
};
