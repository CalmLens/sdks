// The reviews widget's core: aggregated star ratings, distribution histogram, filters, sorting,
// accessible star picker, review title/body, verified badges, helpful votes, reports, merchant/
// community replies, live updates, SSO (with verified claim syncing) and email-code sign-in.

import { html, nothing, render, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { repeat } from "lit-html/directives/repeat.js";
import { decodeClientToken } from "../../contract/ClientToken.js";
import {
  AUTHOR_NAME_MAX_LENGTH,
  DEFAULT_REVIEWS_NAMESPACE,
  POST_BODY_MAX_LENGTH,
  POST_TITLE_MAX_LENGTH,
} from "../../contract/Discussions";
import { humanCheckAppearance } from "../../contract/HumanCheck";
import { brandLogoMarkup, createBrandLogo } from "../BrandLogo";
import { floatHumanCheckFrame } from "../BrowserHumanCheck";
import { clearClassNames, syncClassNames, type WidgetClassNames } from "../ClassNames";
import {
  COMMENTS_BRANDING_URL,
  CommentsApi,
  CommentsApiError,
  type CommentsFetch,
  type DiscussionLiveMessage,
  type DiscussionThreadSort,
  humanCheckRequired,
  type PostRating,
  type RatingSummary,
  reportWidgetLoadError,
  type WidgetAuthor,
  type WidgetPost,
  type WidgetPostPage,
} from "../comments/Api";
import { HumanCheckError, renderHumanCheck } from "../comments/HumanCheck";
import { mergeLivePost, subscribeToComments } from "../comments/Live";
import {
  readAuthorSession,
  readSignedOut,
  readSignedOutAuthor,
  type SavedAuthorSession,
  subscribeAuthorSession,
  writeAuthorSession,
  writeSignedOut,
} from "../comments/Session";
import { renderWidgetCrashFallback } from "../ErrorFallback";
import type { WidgetIcons } from "../Icons";
import { type WidgetLoading, whenNearViewport } from "../LazyMount";
import {
  clearLocaleAttributes,
  type LocaleInput,
  resolveLocaleMessages,
  syncLocaleAttributes,
} from "../Locale";
import { type PiecesPreview, SERVER_LOCALE, SERVER_TIME_ZONE, ServerRoot } from "../MountedWidget";
import type { PieceLayout, PieceTemplates } from "../Pieces";
import { type MentionOptions, renderRichText } from "../RichText";
import { isSafeHttpUrl, isSafeMediaUrl } from "../SafeUrl";
import { templateHtml } from "../ServerHtml";
import { applySiteTheme } from "../SiteTheme";
import { tokenRequestHeaders } from "../TokenRequest";
import type { UploadControllerOptions } from "../UploadController";
import {
  avatarTemplate,
  buttonTemplate,
  errorTemplate,
  iconTemplate,
  noticeTemplate,
} from "../WidgetTemplates";
import {
  formatReviewsMessage,
  type ReviewsMessages,
  resolveReviewsMessages,
  reviewsErrorMessage,
} from "./Messages";
import type { ReviewsInitialPage } from "./Preview";

export type ReviewsThread = WidgetPostPage["thread"];

export type ReviewsTokenSource = () =>
  | string
  | null
  | undefined
  | Promise<string | null | undefined>;

export interface ReviewsWidgetOptions {
  /** The project's ID, `proj_…`. */
  projectId: string;
  /** Thread namespace. Defaults to `"reviews"`. */
  namespace?: string;
  /** Your identifier for the reviewed item, such as a product ID or slug. */
  thread: string;
  /** The host page's URL, used in reply emails. */
  url?: string;
  /** The host page's title. */
  title?: string;
  /** A client token your server signed for its signed-in user (optionally with `author.verified`). */
  token?: string | null;
  /** Returns a client token for the signed-in user, or nothing when signed out. */
  getToken?: ReviewsTokenSource;
  /** Server endpoint that answers `POST { projectId }` with `{ token }`. */
  tokenUrl?: string;
  /** Initial sort order. Defaults to `"newest"`. */
  sort?: DiscussionThreadSort;
  /** Heading level (`1`–`6`) for the reviews heading; defaults to `2`. */
  headingLevel?: 1 | 2 | 3 | 4 | 5 | 6;
  /** Show the optional review headline field. Defaults to `true`. */
  showTitle?: boolean;
  /** Show replies under reviews (e.g. merchant/official responses). Defaults to `true`. */
  allowReplies?: boolean;
  /** The API's base URL, `https://api.calmlens.com/v1` by default. */
  baseUrl?: string;
  /** Optional explicit page origin forwarded to the API. */
  origin?: string;
  /** The CDN's base URL, `https://cdn.calmlens.com/v1` by default. */
  cdnBaseUrl?: string;
  /** Replaces some or all widget text. */
  messages?: Partial<ReviewsMessages>;
  icons?: WidgetIcons;
  classNames?: WidgetClassNames;
  locale?: LocaleInput;
  /** Defers loading reviews and live updates until near the viewport when `"lazy"`. Defaults to `"eager"`. */
  loading?: WidgetLoading;
  /** Renders review bodies as safe Markdown with autolinked URLs. Defaults to `true`. */
  markdown?: boolean;
  /** Enables `@mention` rendering inside review bodies. */
  mentions?: MentionOptions;
  /** Called if rendering throws an unexpected error (crash isolation). */
  onError?: (error: unknown) => void;
  /** Shows live updates over WebSocket. Defaults to `true`. */
  live?: boolean;
  onSignInRequest?: () => void;
  onReviewPosted?: (review: WidgetPost) => void;
  onSummaryChange?: (summary: RatingSummary) => void;
  onSessionChange?: (author: WidgetAuthor | null) => void;
  onCountChange?: (count: number) => void;
  onLoadError?: (error: CommentsApiError) => void;
  fetch?: CommentsFetch;
  WebSocket?: typeof WebSocket;
  createUploadClient?: UploadControllerOptions<File>["createClient"];
}

/** What the reader is writing. A `rating` of `0` is one they haven't chosen yet. */
export interface ReviewDraft {
  rating: PostRating | 0;
  title: string;
  body: string;
}

/** Which reviews are listed. */
export interface ReviewFilters {
  rating?: PostRating;
  withMedia: boolean;
  verified: boolean;
}

/** What the reviews widget shows, for a layout of your own. */
export interface ReviewsWidgetState {
  status: "loading" | "loaded" | "error";
  /**
   * The reviews, each with its `replies`. One that was removed or deleted but has replies stays,
   * with a `body` of `null`.
   */
  reviews: readonly WidgetPost[];
  /** The average rating, and how many reviews gave each one. */
  summary: RatingSummary;
  sort: DiscussionThreadSort;
  filters: ReviewFilters;
  hasMore: boolean;
  loadingMore: boolean;
  /** The signed-in reader. */
  author: WidgetAuthor | null;
  /** Whether `SignInForm` shows. */
  signingIn: boolean;
  closed: boolean;
  /** The reader's suspension or ban, if they have one. */
  restriction: WidgetPostPage["restriction"];
  /** The reader's own review, if they've written one. */
  ownReview: WidgetPost | null;
  /** Whether `Form` shows: the reader can write a review, or is changing theirs. */
  canReview: boolean;
  /** Whether the reader is changing their review. */
  editing: boolean;
  draft: Readonly<ReviewDraft>;
  submitting: boolean;
  /** Why something couldn't be done. */
  error?: string;
  /** What was just done, such as that the review was posted. */
  message?: string;
}

export interface ReviewsWidget {
  /** What it shows now: the same object until something changes. */
  readonly state: ReviewsWidgetState;
  /** Changes some or all of what the reader is writing. */
  setDraft(draft: Partial<ReviewDraft>): void;
  /** Posts the draft, or saves the review being changed, and resolves to whether it worked. */
  submit(): Promise<boolean>;
  /** Starts changing the reader's review, with the draft as it was posted. */
  edit(review: WidgetPost): void;
  cancelEdit(): void;
  /** Deletes the reader's review, without asking first. */
  remove(review: WidgetPost): Promise<void>;
  /** Marks a review as helpful, or takes that back. */
  like(review: WidgetPost): Promise<void>;
  /** Replies to a review, and resolves to whether it worked. */
  reply(review: WidgetPost, body: string): Promise<boolean>;
  /** Reports a review, and resolves to whether it worked. */
  report(review: WidgetPost, reason?: string): Promise<boolean>;
  setSort(sort: DiscussionThreadSort): Promise<void>;
  /** Changes some or all of the filters. */
  setFilters(filters: Partial<ReviewFilters>): Promise<void>;
  loadMore(): Promise<void>;
  /** Signs the reader in with your page's token, or shows `SignInForm` to do it by email. */
  signIn(): Promise<void>;
  signOut(): Promise<void>;
  update(options: ReviewsWidgetOptions): void;
  reload(): void;
  destroy(): void;
}

/** What only some ways of making the widget give it. */
interface ReviewsSetup {
  onReady?: () => void;
  /** Where the app laid the widget's parts out, unless it uses the widget's own layout. */
  layout?: PieceLayout;
  /** Whether a server draws the parts for a layout of the app's own. */
  composed?: boolean;
  /** Shown until the reviews load. */
  page?: ReviewsInitialPage;
}

const EMPTY_DRAFT: ReviewDraft = { rating: 0, title: "", body: "" };

const EMPTY_SUMMARY: RatingSummary = {
  count: 0,
  average: 0,
  counts: { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 },
};

const formatAvg = (avg: number) =>
  avg === 0 ? "0" : Number.isInteger(avg) ? `${avg}.0` : String(Math.round(avg * 10) / 10);

const formatDate = (timestamp: number, server: boolean): string => {
  try {
    return new Intl.DateTimeFormat(server ? SERVER_LOCALE : undefined, {
      dateStyle: "medium",
      timeZone: server ? SERVER_TIME_ZONE : undefined,
    }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toISOString().slice(0, 10);
  }
};

const starsTemplate = (
  rating: number,
  label: string,
  icons?: WidgetIcons,
  size = 16,
): TemplateResult => {
  const filled = Math.round(rating);
  return html`
    <span data-cl-part="reviews-stars" role="img" aria-label=${label}>
      ${[1, 2, 3, 4, 5].map((value) =>
        iconTemplate(
          value <= filled ? "starFilled" : "star",
          icons,
          "reviews-star",
          size,
          value <= filled,
        ),
      )}
    </span>
  `;
};

const sameVerifiedClaim = (
  a: boolean | string[] | undefined,
  b: boolean | string[] | undefined,
): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

const headingTag = (level: number, text: string): TemplateResult => {
  switch (level) {
    case 1:
      return html`<h1 data-cl-part="reviews-title">${text}</h1>`;
    case 3:
      return html`<h3 data-cl-part="reviews-title">${text}</h3>`;
    case 4:
      return html`<h4 data-cl-part="reviews-title">${text}</h4>`;
    case 5:
      return html`<h5 data-cl-part="reviews-title">${text}</h5>`;
    case 6:
      return html`<h6 data-cl-part="reviews-title">${text}</h6>`;
    default:
      return html`<h2 data-cl-part="reviews-title">${text}</h2>`;
  }
};

/** What anyone may read of a server's page. What moderation holds back never reaches the HTML. */
const publicReviews = (page: ReviewsInitialPage): WidgetPost[] =>
  page.posts
    .filter(
      (post) => post.status === "published" || post.status === "limited" || post.body === null,
    )
    .map(
      (post) =>
        ({
          featured: false,
          editedAt: null,
          attachments: [],
          likes: 0,
          liked: false,
          own: false,
          ...post,
          author: { avatarUrl: null, ...post.author },
          replies: post.replies?.filter(
            (reply) =>
              reply.status === undefined ||
              reply.status === "published" ||
              reply.status === "limited",
          ),
        }) as unknown as WidgetPost,
    );

/** Whether a review shows, and not that it was removed or deleted. */
const isVisible = (post: WidgetPost): boolean =>
  post.body !== null &&
  (post.status === "published" ||
    post.status === "limited" ||
    (post.own && post.status === "pending"));

/** The widget in `container`, which on a server only makes HTML: `page`, or that it's loading. */
const makeReviews = (
  container: HTMLElement,
  initialOptions: ReviewsWidgetOptions,
  { onReady, layout, composed = Boolean(layout), page }: ReviewsSetup = {},
): { widget: ReviewsWidget; template: () => TemplateResult; piece: PieceTemplates } => {
  const server = ServerRoot.is(container);
  let snapshot: ReviewsWidgetState | undefined;
  let options: ReviewsWidgetOptions = initialOptions;
  let messages = resolveReviewsMessages(
    resolveLocaleMessages("reviews", options.locale, options.messages),
  );
  let destroyed = false;
  let readyFired = false;
  let api = makeApi(options);
  let activeKey = loadKey(options);

  let loading = true;
  /** Until a token's sign-in is settled, it isn't known whether to offer signing in. */
  let signingIn = false;
  let loadError: string | null = null;
  let loadingMore = false;
  let thread: ReviewsThread | null = null;
  let posts: WidgetPost[] = [];
  let nextCursor: string | null = null;
  let viewerReview: WidgetPost | null = null;
  let restriction: WidgetPostPage["restriction"] = null;
  let session: SavedAuthorSession | undefined;

  let sort: DiscussionThreadSort = options.sort ?? "newest";
  let filterRating: PostRating | undefined;
  let filterWithMedia = false;
  let filterVerified = false;

  // Draft / editor state
  let newDraft = EMPTY_DRAFT;
  let hoverRating = 0;
  let submitting = false;
  let formError: string | null = null;
  let formStatus: string | null = null;

  let editingReview: WidgetPost | null = null;
  let editDraft = EMPTY_DRAFT;
  let editSaving = false;
  let editError: string | null = null;

  let replyingTo: string | null = null;
  let replyBody = "";
  let replySaving = false;
  let replyError: string | null = null;

  let reportingPost: string | null = null;
  let reportReason = "";
  let reportStatus: string | null = null;

  // Auth UI state
  let authStep: "closed" | "email" | "code" = "closed";
  let authEmail = "";
  let authCode = "";
  let authName = "";
  let authError: string | null = null;
  let authBusy = false;
  let tokenSyncedFor: string | null = null;

  let unsubscribeLive: (() => void) | undefined;
  let unsubscribeSession: (() => void) | undefined;
  let abortController: AbortController | undefined;

  function makeApi(opts: ReviewsWidgetOptions) {
    return new CommentsApi({
      projectId: opts.projectId,
      namespace: opts.namespace || DEFAULT_REVIEWS_NAMESPACE,
      baseUrl: opts.baseUrl,
      origin: opts.origin,
      fetch: opts.fetch,
    });
  }

  function loadKey(opts: ReviewsWidgetOptions) {
    return JSON.stringify([
      opts.projectId,
      opts.namespace || DEFAULT_REVIEWS_NAMESPACE,
      opts.thread,
      opts.baseUrl ?? "",
    ]);
  }

  const fireReady = () => {
    if (!readyFired) {
      readyFired = true;
      onReady?.();
    }
  };

  const applyTheme = () => {
    if (thread?.settings.theme) {
      applySiteTheme(container, thread.settings.theme, thread.settings.font ?? null);
    }
  };

  const setSession = (next: SavedAuthorSession | undefined) => {
    const previousId = session?.author.authorId ?? null;
    session = next;
    api.session = next?.session;
    writeAuthorSession(options.projectId, next);
    const nextId = next?.author.authorId ?? null;
    if (previousId !== nextId) options.onSessionChange?.(next?.author ?? null);
  };

  const fetchToken = async (): Promise<string | null> => {
    if (options.token === null) return null;
    if (typeof options.token === "string" && options.token) return options.token;
    if (options.getToken) return (await options.getToken()) ?? null;
    if (options.tokenUrl) {
      const f = options.fetch ?? fetch;
      const res = await f(options.tokenUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...tokenRequestHeaders(options.tokenUrl),
        },
        body: JSON.stringify({ projectId: options.projectId }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { token?: unknown };
      return typeof data?.token === "string" ? data.token : null;
    }
    return null;
  };

  const ensureTokenSession = async (interactive: boolean): Promise<boolean> => {
    const incoming = await fetchToken();
    if (!incoming) {
      if (options.token === null && session?.token) {
        setSession(undefined);
        tokenSyncedFor = null;
      }
      return false;
    }
    const decoded = decodeClientToken(incoming);
    const claim = decoded?.claims.a;
    if (!claim) return false;

    if (!interactive) {
      const signedOutAuthor = readSignedOutAuthor(options.projectId);
      if (readSignedOut(options.projectId) && (!signedOutAuthor || signedOutAuthor === claim.u)) {
        return false;
      }
    }

    const sameUser = session?.author.authorId === claim.u;
    const sameProfile =
      sameUser &&
      session?.token?.name === (claim.n ?? "") &&
      session?.token?.avatarUrl === (claim.a ?? null) &&
      sameVerifiedClaim(session?.token?.verified, claim.v);

    if (sameProfile) {
      tokenSyncedFor = incoming;
      return true;
    }
    if (tokenSyncedFor === incoming && session) return true;

    try {
      const created = await api.signInWithToken(incoming, { silent: !interactive });
      writeSignedOut(options.projectId, false);
      tokenSyncedFor = incoming;
      setSession({
        ...created,
        token: {
          name: claim.n ?? created.author.name,
          avatarUrl: claim.a ?? null,
          ...(claim.v !== undefined ? { verified: claim.v } : {}),
        },
      });
      return true;
    } catch (error) {
      if (error instanceof CommentsApiError && error.code === "author/erased" && !interactive) {
        return false;
      }
      if (interactive) {
        authError = reviewsErrorMessage(error, messages);
        draw();
      }
      return false;
    }
  };

  const runHumanCheck = async (
    action: "discussion-sign-in" | "discussion-post",
  ): Promise<string> => {
    const mode =
      action === "discussion-sign-in" ? "always" : (thread?.settings.humanCheck ?? "off");
    if (mode === "off") return "";
    const appearance = humanCheckAppearance(mode === "always" ? "always" : "invisible");
    let floating: ReturnType<typeof floatHumanCheckFrame> | undefined;
    const check = renderHumanCheck({
      cdnBaseUrl: options.cdnBaseUrl,
      action,
      appearance,
      theme: "light",
      title: messages.title,
      onInteractive: () => floating?.show(),
    });
    floating = floatHumanCheckFrame(check.frame, {
      title: messages.title,
      theme: "light",
      anchor: () => container,
    });
    if (appearance === "always") floating.show();
    try {
      return await check.token();
    } finally {
      check.remove();
      floating.remove();
    }
  };

  const postWithHumanCheck = async (
    payload: Parameters<CommentsApi["postComment"]>[0],
  ): Promise<WidgetPost> => {
    try {
      return await api.postComment(payload);
    } catch (error) {
      const required = humanCheckRequired(error);
      if (!required) throw error;
      const token = await runHumanCheck("discussion-post");
      await api.createHumanPass(token);
      return await api.postComment(payload);
    }
  };

  const startLive = () => {
    unsubscribeLive?.();
    unsubscribeLive = undefined;
    if (options.live === false || destroyed) return;
    const Socket = options.WebSocket ?? (typeof WebSocket !== "undefined" ? WebSocket : undefined);
    if (!Socket) return;
    unsubscribeLive = subscribeToComments(
      api.liveUrl(options.thread),
      Socket,
      (message: DiscussionLiveMessage) => {
        if (destroyed) return;
        if (message.type === "count" && thread) {
          thread = { ...thread, postCount: message.postCount };
          options.onCountChange?.(message.postCount);
          draw();
        } else if (message.type === "rating" && thread) {
          thread = { ...thread, ratingSummary: message.ratingSummary };
          options.onSummaryChange?.(message.ratingSummary);
          draw();
        } else if (message.type === "thread" && thread) {
          thread = { ...thread, status: message.status };
          draw();
        } else if (message.type === "removed") {
          posts = posts.filter((post) => post.id !== message.postId);
          if (viewerReview?.id === message.postId) viewerReview = null;
          draw();
        } else if (message.type === "post") {
          const incoming = message.post;
          if (incoming.parentId === null) {
            const matches =
              (filterRating === undefined || incoming.rating === filterRating) &&
              (!filterWithMedia || incoming.attachments.length > 0) &&
              (!filterVerified || incoming.verified);
            const idx = posts.findIndex((p) => p.id === incoming.id);
            if (idx >= 0) {
              if (matches)
                posts = posts.map((p, i) => (i === idx ? mergeLivePost(p, incoming) : p));
              else posts = posts.filter((p) => p.id !== incoming.id);
            } else if (matches && incoming.rating !== null) {
              posts = [incoming, ...posts];
            }
            if (
              session &&
              incoming.author.authorId === session.author.authorId &&
              incoming.rating !== null
            ) {
              viewerReview =
                viewerReview?.id === incoming.id
                  ? mergeLivePost(viewerReview, incoming)
                  : { ...incoming, own: true };
            }
          } else {
            posts = posts.map((p) => {
              if (p.id !== incoming.parentId) return p;
              const existing = p.replies ?? [];
              const idx = existing.findIndex((r) => r.id === incoming.id);
              const replies =
                idx >= 0
                  ? existing.map((r, i) => (i === idx ? mergeLivePost(r, incoming) : r))
                  : [...existing, incoming];
              return { ...p, replies, replyCount: Math.max(p.replyCount, replies.length) };
            });
          }
          draw();
        }
      },
      { onReconnect: () => void loadThread({ preserve: true }) },
    );
  };

  const loadThread = async ({
    cursor,
    preserve = false,
  }: {
    cursor?: string | null;
    preserve?: boolean;
  } = {}) => {
    if (destroyed) return;
    const isPaging = Boolean(cursor);
    if (!isPaging) {
      abortController?.abort();
      abortController = new AbortController();
      if (!preserve) loading = true;
      loadError = null;
    } else {
      loadingMore = true;
    }
    draw();

    try {
      const page = await api.listComments({
        thread: options.thread,
        sort,
        rating: filterRating,
        withMedia: filterWithMedia || undefined,
        verified: filterVerified || undefined,
        cursor: cursor ?? undefined,
        signal: abortController?.signal,
      });
      if (destroyed) return;
      const prevCount = thread?.postCount;
      const prevSummary = thread?.ratingSummary;
      thread = page.thread;
      restriction = page.restriction;
      viewerReview = page.viewerReview ?? null;
      nextCursor = page.nextCursor;
      posts = isPaging ? [...posts, ...page.posts] : page.posts;
      loading = false;
      loadingMore = false;
      loadError = null;
      applyTheme();
      if (prevCount !== thread.postCount) options.onCountChange?.(thread.postCount);
      if (
        !prevSummary ||
        prevSummary.count !== thread.ratingSummary.count ||
        prevSummary.average !== thread.ratingSummary.average
      ) {
        options.onSummaryChange?.(thread.ratingSummary);
      }
      fireReady();
      draw();
      if (!isPaging) startLive();
    } catch (error) {
      if (destroyed) return;
      if (error instanceof CommentsApiError && error.code === "sdk/cancelled") return;
      loading = false;
      loadingMore = false;
      if (error instanceof CommentsApiError) {
        reportWidgetLoadError(error, "couldn't load", options.onLoadError, "reviews");
      }
      loadError =
        error instanceof CommentsApiError
          ? reviewsErrorMessage(error, messages)
          : messages.loadError;
      fireReady();
      draw();
    }
  };

  const handleSignInClick = async () => {
    authError = null;
    const signedIn = await ensureTokenSession(true);
    if (signedIn) {
      authStep = "closed";
      await loadThread({ preserve: true });
      return;
    }
    if (thread?.settings.signIn.email) {
      authStep = "email";
      draw();
      return;
    }
    options.onSignInRequest?.();
  };

  const handleSendEmailCode = async (event: Event) => {
    event.preventDefault();
    if (!authEmail.trim() || authBusy) return;
    authBusy = true;
    authError = null;
    draw();
    try {
      const turnstile = await runHumanCheck("discussion-sign-in");
      await api.sendEmailCode(authEmail.trim(), turnstile);
      authStep = "code";
    } catch (error) {
      authError =
        error instanceof HumanCheckError ? error.message : reviewsErrorMessage(error, messages);
    } finally {
      authBusy = false;
      draw();
    }
  };

  const handleVerifyEmailCode = async (event: Event) => {
    event.preventDefault();
    if (!authEmail.trim() || !authCode.trim() || authBusy) return;
    authBusy = true;
    authError = null;
    draw();
    try {
      const created = await api.signInWithEmail({
        email: authEmail.trim(),
        code: authCode.trim(),
        ...(authName.trim() ? { name: authName.trim() } : {}),
      });
      writeSignedOut(options.projectId, false);
      setSession(created);
      authStep = "closed";
      authCode = "";
      await loadThread({ preserve: true });
    } catch (error) {
      authError = reviewsErrorMessage(error, messages);
    } finally {
      authBusy = false;
      draw();
    }
  };

  const handleSignOut = async () => {
    const previous = session;
    writeSignedOut(options.projectId, previous?.author.authorId ?? true);
    tokenSyncedFor = null;
    setSession(undefined);
    editingReview = null;
    await api.endSession(previous?.session).catch(() => undefined);
    await loadThread({ preserve: true });
  };

  const changeDraft = (change: Partial<ReviewDraft>) => {
    if (editingReview) editDraft = { ...editDraft, ...change };
    else newDraft = { ...newDraft, ...change };
  };

  /** Keeps what's typed, which is already in its box. */
  const typeDraft = (change: Partial<ReviewDraft>) => {
    changeDraft(change);
    snapshot = undefined;
    layout?.notify();
  };

  const postReview = async (): Promise<boolean> => {
    if (submitting || !session) return false;
    const { rating, title, body } = newDraft;
    if (rating < 1 || rating > 5) {
      formError = messages.ratingRequired;
      draw();
      return false;
    }
    const text = body.trim();
    if (!text) return false;
    submitting = true;
    formError = null;
    formStatus = null;
    draw();
    try {
      const posted = await postWithHumanCheck({
        thread: {
          key: options.thread,
          namespace: options.namespace || DEFAULT_REVIEWS_NAMESPACE,
          ...(options.url ? { url: options.url } : {}),
          ...(options.title ? { title: options.title } : {}),
        },
        body: text,
        rating: rating as PostRating,
        ...(options.showTitle !== false && title.trim() ? { title: title.trim() } : {}),
      });
      options.onReviewPosted?.(posted);
      newDraft = EMPTY_DRAFT;
      if (posted.status === "removed") {
        formError = messages.reviewRemoved;
      } else if (posted.status === "pending") {
        formStatus = messages.reviewPending;
        viewerReview = posted;
      } else {
        formStatus = messages.reviewSubmitted;
        viewerReview = posted;
      }
      await loadThread({ preserve: true });
      return posted.status !== "removed";
    } catch (error) {
      if (error instanceof CommentsApiError && error.code === "post/already-reviewed") {
        await loadThread({ preserve: true });
        return false;
      }
      formError =
        error instanceof HumanCheckError ? error.message : reviewsErrorMessage(error, messages);
      return false;
    } finally {
      submitting = false;
      draw();
    }
  };

  const startEditReview = (review: WidgetPost) => {
    editingReview = review;
    editDraft = {
      rating: (review.rating ?? 5) as PostRating,
      title: review.title ?? "",
      body: review.body ?? "",
    };
    hoverRating = 0;
    editError = null;
    formStatus = null;
    formError = null;
    draw();
  };

  const cancelEdit = () => {
    editingReview = null;
    editError = null;
    draw();
  };

  const saveReview = async (): Promise<boolean> => {
    if (!editingReview || editSaving) return false;
    const { rating, title, body } = editDraft;
    if (rating < 1 || rating > 5) {
      editError = messages.ratingRequired;
      draw();
      return false;
    }
    const text = body.trim();
    if (!text) return false;
    editSaving = true;
    editError = null;
    draw();
    try {
      const updated = await api.editComment(editingReview.id, text, {
        rating: rating as PostRating,
        title: options.showTitle === false ? undefined : title.trim() || null,
      });
      editingReview = null;
      viewerReview = updated;
      formStatus = messages.reviewUpdated;
      await loadThread({ preserve: true });
      return true;
    } catch (error) {
      editError = reviewsErrorMessage(error, messages);
      return false;
    } finally {
      editSaving = false;
      draw();
    }
  };

  const submit = () => (editingReview ? saveReview() : postReview());

  const deleteReview = async (post: WidgetPost) => {
    try {
      await api.deleteComment(post.id);
      if (viewerReview?.id === post.id) viewerReview = null;
      if (editingReview?.id === post.id) editingReview = null;
      await loadThread({ preserve: true });
    } catch (error) {
      formError = reviewsErrorMessage(error, messages);
      draw();
    }
  };

  const handleToggleLike = async (post: WidgetPost) => {
    if (!session) {
      await handleSignInClick();
      return;
    }
    try {
      const result = await api.setLike(post.id, !post.liked);
      const liked = (entry: WidgetPost) =>
        entry.id === post.id ? { ...entry, liked: result.liked, likes: result.likes } : entry;
      posts = posts.map((entry) => liked({ ...entry, replies: entry.replies?.map(liked) }));
      if (viewerReview?.id === post.id) {
        viewerReview = { ...viewerReview, liked: result.liked, likes: result.likes };
      }
      draw();
    } catch (error) {
      formError = reviewsErrorMessage(error, messages);
      draw();
    }
  };

  const postReply = async (parent: WidgetPost, body: string): Promise<boolean> => {
    if (!session || replySaving || !body.trim()) return false;
    replySaving = true;
    replyError = null;
    draw();
    try {
      await postWithHumanCheck({
        thread: {
          key: options.thread,
          namespace: options.namespace || DEFAULT_REVIEWS_NAMESPACE,
          ...(options.url ? { url: options.url } : {}),
          ...(options.title ? { title: options.title } : {}),
        },
        parentId: parent.id,
        body: body.trim(),
      });
      replyingTo = null;
      replyBody = "";
      await loadThread({ preserve: true });
      return true;
    } catch (error) {
      replyError = reviewsErrorMessage(error, messages);
      return false;
    } finally {
      replySaving = false;
      draw();
    }
  };

  const reportReview = async (postId: string, reason: string): Promise<boolean> => {
    if (!session) return false;
    try {
      await api.reportComment(postId, reason.trim() || undefined);
      reportingPost = null;
      reportReason = "";
      reportStatus = messages.reportSubmitted;
      draw();
      return true;
    } catch (error) {
      formError = reviewsErrorMessage(error, messages);
      draw();
      return false;
    }
  };

  const starLabel = (star: number): string =>
    formatReviewsMessage(star === 1 ? messages.starLabelOne : messages.starLabelMany, {
      count: star,
    });

  const renderStarPicker = (): TemplateResult => {
    const current = (editingReview ? editDraft : newDraft).rating;
    const active = hoverRating || current;
    const onSelect = (rating: PostRating) => {
      changeDraft({ rating });
      if (!editingReview) formError = null;
      draw();
    };
    const onHover = (value: number) => {
      hoverRating = value;
      draw();
    };
    return html`
      <div
        data-cl-part="reviews-picker"
        role="radiogroup"
        aria-label=${messages.ratingLabel}
        @mouseleave=${() => onHover(0)}
      >
        ${([1, 2, 3, 4, 5] as const).map((star) => {
          return html`
            <button
              type="button"
              role="radio"
              aria-checked=${current === star ? "true" : "false"}
              aria-label=${starLabel(star)}
              tabindex=${current === star || (current === 0 && star === 1) ? "0" : "-1"}
              data-cl-part="reviews-picker-star"
              data-cl-active=${star <= active ? "" : nothing}
              @mouseenter=${() => onHover(star)}
              @click=${() => onSelect(star)}
              @keydown=${(e: KeyboardEvent) => {
                if (e.key === "ArrowRight" || e.key === "ArrowUp") {
                  e.preventDefault();
                  onSelect(Math.min(5, (current || 1) + 1) as PostRating);
                } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
                  e.preventDefault();
                  onSelect(Math.max(1, (current || 1) - 1) as PostRating);
                }
              }}
            >
              ${iconTemplate(star <= active ? "starFilled" : "star", options.icons, undefined, 22)}
            </button>
          `;
        })}
      </div>
    `;
  };

  const summary = (): RatingSummary => thread?.ratingSummary ?? EMPTY_SUMMARY;

  const averageTemplate = (): TemplateResult =>
    html`<span data-cl-part="reviews-average">${formatAvg(summary().average)}</span>`;

  const averageStarsTemplate = (): TemplateResult => {
    const { average, count } = summary();
    const label =
      count > 0
        ? formatReviewsMessage(messages.ratingValueLabel, { rating: formatAvg(average) })
        : messages.noRatings;
    return starsTemplate(average, label, options.icons, 18);
  };

  const countTemplate = (): TemplateResult => {
    const { count } = summary();
    return html`<p data-cl-part="reviews-count">${formatReviewsMessage(
      count === 1 ? messages.reviewCountOne : messages.reviewCount,
      { count },
    )}</p>`;
  };

  /** How many reviews gave each rating, which filter by it when pressed. */
  const breakdownTemplate = (): TemplateResult => {
    const { count: total, counts } = summary();
    return html`
      <ul data-cl-part="reviews-histogram" aria-label=${messages.filterLabel}>
        ${([5, 4, 3, 2, 1] as const).map((star) => {
          const count = counts[star] ?? 0;
          const pct = total > 0 ? Math.round((count / total) * 100) : 0;
          const pressed = filterRating === star;
          return html`
            <li>
              <button
                type="button"
                data-cl-part="reviews-bar-row"
                aria-pressed=${pressed ? "true" : "false"}
                @click=${() => void setFilters({ rating: pressed ? undefined : star })}
              >
                <span>${starLabel(star)}</span>
                <span data-cl-part="reviews-bar-track" aria-hidden="true">
                  <span data-cl-part="reviews-bar-fill" style=${`width:${pct}%`}></span>
                </span>
                <span data-cl-part="reviews-bar-count">${count}</span>
              </button>
            </li>
          `;
        })}
      </ul>
    `;
  };

  const renderHeader = (): TemplateResult => html`
    <div data-cl-part="reviews-header">
      <div data-cl-part="reviews-summary">
        ${headingTag(options.headingLevel ?? 2, messages.title)}
        <div data-cl-part="reviews-score-row">
          ${averageTemplate()}
          ${averageStarsTemplate()}
        </div>
        ${countTemplate()}
      </div>
      ${breakdownTemplate()}
    </div>
  `;

  const hasFilters = () => filterRating !== undefined || filterWithMedia || filterVerified;

  const setFilters = (filters: Partial<ReviewFilters>): Promise<void> => {
    if ("rating" in filters) filterRating = filters.rating;
    filterWithMedia = filters.withMedia ?? filterWithMedia;
    filterVerified = filters.verified ?? filterVerified;
    return loadThread({ preserve: true });
  };

  const setSort = (next: DiscussionThreadSort): Promise<void> => {
    sort = next;
    return loadThread({ preserve: true });
  };

  const filtersTemplate = (): TemplateResult => {
    const chip = (label: string, pressed: boolean, filters: Partial<ReviewFilters>) => html`
      <button
        type="button"
        data-cl-part="reviews-chip"
        aria-pressed=${pressed ? "true" : "false"}
        @click=${() => void setFilters(filters)}
      >
        ${label}
      </button>
    `;
    return html`
      <div data-cl-part="reviews-filters" role="group" aria-label=${messages.filterLabel}>
        ${chip(messages.withMedia, filterWithMedia, { withMedia: !filterWithMedia })}
        ${chip(messages.verifiedOnly, filterVerified, { verified: !filterVerified })}
        ${
          hasFilters()
            ? html`<button
                type="button"
                data-cl-part="review-action"
                @click=${() =>
                  void setFilters({ rating: undefined, withMedia: false, verified: false })}
              >
                ${messages.clearFilters}
              </button>`
            : nothing
        }
      </div>
    `;
  };

  const sortTemplate = (): TemplateResult => {
    // The app's own element takes its value before its options are drawn, so one is marked too.
    const option = (value: DiscussionThreadSort, name: string) =>
      html`<option value=${value} ?selected=${composed && value === sort}>${name}</option>`;
    return html`
      <select
        data-cl-part="reviews-select"
        aria-label=${composed ? messages.sortLabel : nothing}
        .value=${live(sort)}
        @change=${(e: Event) =>
          void setSort((e.target as HTMLSelectElement).value as DiscussionThreadSort)}
      >
        ${option("newest", messages.sortNewest)}
        ${option("top", messages.sortTop)}
        ${option("highest", messages.sortHighest)}
        ${option("lowest", messages.sortLowest)}
      </select>
    `;
  };

  const accountButton = (label: string, onClick: () => void): TemplateResult =>
    html`<button type="button" data-cl-button="outline" @click=${onClick}>
      ${label}
    </button>`;

  const signInTemplate = () =>
    session || signingIn ? nothing : accountButton(messages.signIn, () => void handleSignInClick());

  const signOutTemplate = () =>
    session ? accountButton(messages.signOut, () => void handleSignOut()) : nothing;

  const renderToolbar = (): TemplateResult => html`
    <div data-cl-part="reviews-toolbar">
      ${filtersTemplate()}
      <div data-cl-part="reviews-controls-right">
        <label data-cl-part="reviews-sort">
          <span>${messages.sortLabel}</span>
          ${sortTemplate()}
        </label>
        ${signOutTemplate()}
        ${signInTemplate()}
      </div>
    </div>
  `;

  /** Pictures that didn't load, whose authors show by their initial. */
  const brokenAvatars = new Set<string>();

  const submitButton = (label: string, busy: boolean): TemplateResult =>
    buttonTemplate({
      label,
      variant: "primary",
      type: "submit",
      busy,
      disabled: busy,
      icons: options.icons,
    });

  const renderAuthBox = (): TemplateResult | typeof nothing => {
    if (authStep === "closed" || session) return nothing;
    if (authStep === "email") {
      return html`
        <form data-cl-part="reviews-auth-form" @submit=${(e: Event) => void handleSendEmailCode(e)}>
          <p data-cl-part="reviews-count">${messages.emailPrompt}</p>
          <input
            type="email"
            required
            data-cl-part="reviews-input"
            placeholder=${messages.emailPlaceholder}
            .value=${live(authEmail)}
            @input=${(e: Event) => {
              authEmail = (e.target as HTMLInputElement).value;
            }}
          />
          ${errorTemplate({ part: "reviews-error", message: authError })}
          <div data-cl-part="reviews-auth-row">
            ${submitButton(messages.sendCode, authBusy)}
            <button
              type="button"
              data-cl-button="outline"
              @click=${() => {
                authStep = "code";
                authError = null;
                draw();
              }}
            >
              ${messages.haveCode}
            </button>
            <button
              type="button"
              data-cl-button="bare"
              @click=${() => {
                authStep = "closed";
                authError = null;
                draw();
              }}
            >
              ${messages.cancel}
            </button>
          </div>
        </form>
      `;
    }
    return html`
      <form data-cl-part="reviews-auth-form" @submit=${(e: Event) => void handleVerifyEmailCode(e)}>
        <input
          type="email"
          required
          data-cl-part="reviews-input"
          placeholder=${messages.emailPlaceholder}
          .value=${live(authEmail)}
          @input=${(e: Event) => {
            authEmail = (e.target as HTMLInputElement).value;
          }}
        />
        <input
          type="text"
          required
          inputmode="numeric"
          data-cl-part="reviews-input"
          placeholder=${messages.codePlaceholder}
          .value=${live(authCode)}
          @input=${(e: Event) => {
            authCode = (e.target as HTMLInputElement).value;
          }}
        />
        <input
          type="text"
          maxlength=${String(AUTHOR_NAME_MAX_LENGTH)}
          data-cl-part="reviews-input"
          placeholder=${messages.namePlaceholder}
          .value=${live(authName)}
          @input=${(e: Event) => {
            authName = (e.target as HTMLInputElement).value;
          }}
        />
        ${errorTemplate({ part: "reviews-error", message: authError })}
        <div data-cl-part="reviews-auth-row">
          ${submitButton(messages.verifyCode, authBusy)}
          <button
            type="button"
            data-cl-button="bare"
            @click=${() => {
              authStep = "email";
              authError = null;
              draw();
            }}
          >
            ${messages.back}
          </button>
        </div>
      </form>
    `;
  };

  const noticeText = (text: string): TemplateResult =>
    html`<p data-cl-part="reviews-notice">${text}</p>`;

  /** Why nobody, or this reader, can write a review, when signing in wouldn't help. */
  const cannotReview = (): string | undefined => {
    if (thread?.status === "closed") return messages.closed;
    if (!restriction) return undefined;
    return restriction.status === "banned"
      ? messages.restrictedBanned
      : messages.restrictedSuspended;
  };

  const canReview = () =>
    !loading &&
    !loadError &&
    Boolean(session) &&
    !cannotReview() &&
    (Boolean(editingReview) || !viewerReview);

  /** In the app's layout there may be no label around a field, so it needs a name. */
  const fieldLabel = (label: string) => (composed ? label : nothing);

  const titleInputTemplate = (): TemplateResult | typeof nothing =>
    options.showTitle === false
      ? nothing
      : html`<input
          type="text"
          maxlength=${String(POST_TITLE_MAX_LENGTH)}
          data-cl-part="reviews-input"
          aria-label=${fieldLabel(messages.titleLabel)}
          placeholder=${messages.titlePlaceholder}
          .value=${live((editingReview ? editDraft : newDraft).title)}
          @input=${(e: Event) => typeDraft({ title: (e.target as HTMLInputElement).value })}
        />`;

  const bodyInputTemplate = (): TemplateResult => html`<textarea
    rows="3"
    required
    maxlength=${String(POST_BODY_MAX_LENGTH)}
    data-cl-part="reviews-input"
    aria-label=${fieldLabel(messages.bodyLabel)}
    placeholder=${messages.bodyPlaceholder}
    .value=${live((editingReview ? editDraft : newDraft).body)}
    @input=${(e: Event) => typeDraft({ body: (e.target as HTMLTextAreaElement).value })}
  ></textarea>`;

  const formErrorTemplate = () =>
    errorTemplate({ part: "reviews-error", message: editingReview ? editError : formError });

  const submitTemplate = (): TemplateResult =>
    editingReview
      ? submitButton(messages.saveChanges, editSaving)
      : submitButton(messages.submit, submitting);

  const cancelButton = (variant: string, onClick: () => void): TemplateResult => html`<button
    type="button"
    data-cl-button=${variant}
    @click=${onClick}
  >
    ${messages.cancel}
  </button>`;

  const cancelTemplate = () => (editingReview ? cancelButton("outline", cancelEdit) : nothing);

  /** Writes a review, or changes the reader's own. */
  const formTemplate = (): TemplateResult => html`
    <form
      data-cl-part="reviews-form"
      @submit=${(e: Event) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div data-cl-part="reviews-field">
        <span data-cl-part="reviews-label">${messages.ratingLabel}</span>
        ${renderStarPicker()}
      </div>
      ${
        options.showTitle !== false
          ? html`
              <label data-cl-part="reviews-field">
                <span data-cl-part="reviews-label">${messages.titleLabel}</span>
                ${titleInputTemplate()}
              </label>
            `
          : nothing
      }
      <label data-cl-part="reviews-field">
        <span data-cl-part="reviews-label">${messages.bodyLabel}</span>
        ${bodyInputTemplate()}
      </label>
      ${formErrorTemplate()}
      <div data-cl-part="reviews-auth-row">
        ${submitTemplate()}
        ${cancelTemplate()}
      </div>
    </form>
  `;

  /** Where the reader's own review was, with a button to change it. */
  const ownReviewTemplate = (review: WidgetPost): TemplateResult => html`
    <div data-cl-part="reviews-own-banner">
      <span>
        <strong>${messages.yourReview}</strong>
        ${review.status === "pending" ? html` · ${messages.pending}` : nothing}
        ${review.rating !== null ? html` · ${reviewStarsTemplate(review, 14)}` : nothing}
      </span>
      <button type="button" data-cl-button="outline" @click=${() => startEditReview(review)}>
        ${messages.editYourReview}
      </button>
    </div>
  `;

  const renderComposerArea = (): TemplateResult => {
    const reason = cannotReview();
    if (reason) return noticeText(reason);
    if (!session) {
      return html`
        <div data-cl-part="reviews-own-banner">
          <span>${messages.signInToReview}</span>
          <button type="button" data-cl-button="primary" @click=${() => void handleSignInClick()}>
            ${messages.writeReview}
          </button>
        </div>
      `;
    }
    if (viewerReview && !editingReview) return ownReviewTemplate(viewerReview);
    return html`
      <div data-cl-part="reviews-compose-card">
        <strong>${editingReview ? messages.editYourReview : messages.writeReview}</strong>
        ${formTemplate()}
      </div>
    `;
  };

  const reviewStarsTemplate = (post: WidgetPost, size = 15) =>
    post.rating === null
      ? nothing
      : starsTemplate(
          post.rating,
          formatReviewsMessage(messages.ratingValueLabel, { rating: post.rating }),
          options.icons,
          size,
        );

  /** Someone's picture, unless it isn't safe to show or didn't load. */
  const avatarUrl = (url: string | null): string | undefined =>
    url && isSafeMediaUrl(url) && !brokenAvatars.has(url) ? url : undefined;

  const reviewAvatarTemplate = ({ author }: WidgetPost): TemplateResult => {
    const url = avatarUrl(author.avatarUrl);
    return avatarTemplate({
      part: "review-avatar",
      name: author.name,
      url,
      onError: () => {
        if (url) brokenAvatars.add(url);
        draw();
      },
    });
  };

  /** Who wrote it, or that it's gone. */
  const authorName = (post: WidgetPost): string => {
    if (post.parentId || isVisible(post)) return post.author.name;
    return post.status === "deleted" ? messages.deletedPlaceholder : messages.removedPlaceholder;
  };

  const authorTemplate = (post: WidgetPost): TemplateResult =>
    html`<span data-cl-part="review-author">${authorName(post)}</span>`;

  const verifiedTemplate = (post: WidgetPost) =>
    post.verified
      ? html`<span data-cl-part="review-verified">
          ${iconTemplate("verified", options.icons, undefined, 13)}
          ${messages.verified}
        </span>`
      : nothing;

  const dateTemplate = (post: WidgetPost) =>
    post.createdAt === undefined
      ? nothing
      : html`<span data-cl-part="review-date">${formatDate(post.createdAt, server)}</span>`;

  const headlineTemplate = (post: WidgetPost) =>
    post.title ? html`<h3 data-cl-part="review-title" dir="auto">${post.title}</h3>` : nothing;

  const bodyTemplate = (post: WidgetPost) => {
    if (!post.body) return nothing;
    if (options.markdown === false && !options.mentions) {
      return html`<p data-cl-part="review-body" dir="auto">${post.body}</p>`;
    }
    return renderRichText(post.body, {
      markdown: options.markdown !== false,
      mentions: options.mentions,
      part: "review-body",
    });
  };

  const noteText = (text: string): TemplateResult =>
    html`<p data-cl-part="review-note">${text}</p>`;

  const maskedNoteTemplate = (post: WidgetPost) =>
    post.own && post.masked && post.body ? noteText(messages.maskedNote) : nothing;

  const attachmentsTemplate = (post: WidgetPost) =>
    post.attachments.length
      ? html`
          <div data-cl-part="review-attachments">
            ${post.attachments.map((att) =>
              isSafeMediaUrl(att.url)
                ? att.type === "video"
                  ? html`<span data-cl-part="review-attachment">
                      <video src=${att.url} poster=${isSafeMediaUrl(att.previewUrl) ? att.previewUrl : nothing} controls preload="metadata"></video>
                    </span>`
                  : html`<a data-cl-part="review-attachment" href=${isSafeHttpUrl(att.url) ? att.url : nothing} target="_blank" rel="noopener noreferrer">
                      <img src=${isSafeMediaUrl(att.previewUrl) ? att.previewUrl : att.url} alt="" />
                    </a>`
                : nothing,
            )}
          </div>
        `
      : nothing;

  const actionTemplate = (label: string, onClick: () => void): TemplateResult => html`<button
    type="button"
    data-cl-part="review-action"
    @click=${onClick}
  >
    ${label}
  </button>`;

  const likeTemplate = (post: WidgetPost) =>
    thread?.settings.reactions && post.status !== "pending"
      ? html`<button
          type="button"
          data-cl-part="review-action"
          aria-pressed=${post.liked ? "true" : "false"}
          @click=${() => void handleToggleLike(post)}
        >
          ${iconTemplate("like", options.icons, undefined, 14)}
          ${
            post.likes > 0
              ? formatReviewsMessage(messages.helpfulCount, { count: post.likes })
              : messages.helpful
          }
        </button>`
      : nothing;

  const replyTemplate = (post: WidgetPost) =>
    options.allowReplies !== false && thread?.status === "open" && post.status !== "pending"
      ? actionTemplate(messages.reply, () => {
          if (!session) {
            void handleSignInClick();
            return;
          }
          replyingTo = replyingTo === post.id ? null : post.id;
          replyBody = "";
          replyError = null;
          draw();
        })
      : nothing;

  const editTemplate = (post: WidgetPost) =>
    post.own ? actionTemplate(messages.edit, () => startEditReview(post)) : nothing;

  const deleteTemplate = (post: WidgetPost) =>
    post.own
      ? actionTemplate(messages.delete, () => {
          if (typeof confirm === "function" && !confirm(messages.deleteConfirm)) return;
          void deleteReview(post);
        })
      : nothing;

  const reportTemplate = (post: WidgetPost) =>
    !post.own && session && post.status !== "pending"
      ? actionTemplate(messages.report, () => {
          reportingPost = reportingPost === post.id ? null : post.id;
          reportReason = "";
          draw();
        })
      : nothing;

  const reportFormTemplate = (post: WidgetPost) =>
    reportingPost === post.id
      ? html`
          <form
            data-cl-part="reviews-form"
            @submit=${(e: Event) => {
              e.preventDefault();
              void reportReview(post.id, reportReason);
            }}
          >
            <input
              type="text"
              data-cl-part="reviews-input"
              placeholder=${messages.reportPlaceholder}
              .value=${live(reportReason)}
              @input=${(e: Event) => {
                reportReason = (e.target as HTMLInputElement).value;
              }}
            />
            <div data-cl-part="reviews-auth-row">
              <button type="submit" data-cl-button="primary">${messages.report}</button>
              ${cancelButton("bare", () => {
                reportingPost = null;
                draw();
              })}
            </div>
          </form>
        `
      : nothing;

  const replyFormTemplate = (post: WidgetPost) =>
    replyingTo === post.id
      ? html`
          <form
            data-cl-part="reviews-form"
            @submit=${(e: Event) => {
              e.preventDefault();
              void postReply(post, replyBody);
            }}
          >
            <textarea
              rows="2"
              required
              maxlength=${String(POST_BODY_MAX_LENGTH)}
              data-cl-part="reviews-input"
              placeholder=${messages.replyPlaceholder}
              .value=${live(replyBody)}
              @input=${(e: Event) => {
                replyBody = (e.target as HTMLTextAreaElement).value;
              }}
            ></textarea>
            ${errorTemplate({ part: "reviews-error", message: replyError })}
            <div data-cl-part="reviews-auth-row">
              ${submitButton(messages.postReply, replySaving)}
              ${cancelButton("bare", () => {
                replyingTo = null;
                draw();
              })}
            </div>
          </form>
        `
      : nothing;

  const replyItemTemplate = (reply: WidgetPost): TemplateResult => html`
    <li data-cl-part="review-reply">
      <header data-cl-part="review-head">
        ${authorTemplate(reply)}
        ${verifiedTemplate(reply)}
        ${dateTemplate(reply)}
      </header>
      ${bodyTemplate(reply)}
      ${maskedNoteTemplate(reply)}
    </li>
  `;

  const repliesTemplate = (post: WidgetPost) =>
    options.allowReplies !== false && post.replies?.length
      ? html`
          <ol data-cl-part="review-replies" aria-label=${messages.replies}>
            ${post.replies.map(replyItemTemplate)}
          </ol>
        `
      : nothing;

  const renderReviewItem = (post: WidgetPost): TemplateResult => {
    const visible = isVisible(post);
    return html`
      <li>
        <article data-cl-part="review" aria-label=${authorName(post)} data-cl-review-id=${post.id}>
          <header data-cl-part="review-head">
            ${visible ? reviewStarsTemplate(post) : nothing}
            ${visible ? reviewAvatarTemplate(post) : nothing}
            ${authorTemplate(post)}
            ${visible ? verifiedTemplate(post) : nothing}
            ${
              visible && post.featured
                ? html`<span data-cl-part="review-badge">${messages.featured}</span>`
                : nothing
            }
            ${
              post.status === "pending"
                ? html`<span data-cl-part="review-badge">${messages.pending}</span>`
                : nothing
            }
            ${dateTemplate(post)}
            ${
              post.editedAt
                ? html`<span data-cl-part="review-date">(${messages.edited})</span>`
                : nothing
            }
          </header>
          ${
            visible
              ? html`
                  ${headlineTemplate(post)}
                  ${bodyTemplate(post)}
                  ${maskedNoteTemplate(post)}
                  ${attachmentsTemplate(post)}
                  <div data-cl-part="review-actions">
                    ${likeTemplate(post)}
                    ${replyTemplate(post)}
                    ${editTemplate(post)}
                    ${deleteTemplate(post)}
                    ${reportTemplate(post)}
                  </div>
                `
              : nothing
          }
          ${reportFormTemplate(post)}
          ${replyFormTemplate(post)}
          ${repliesTemplate(post)}
        </article>
      </li>
    `;
  };

  const messageTemplate = (message: string): TemplateResult =>
    html`<p data-cl-part="reviews-status" role="status">${message}</p>`;

  const loadingTemplate = (): TemplateResult =>
    noticeTemplate({
      part: "reviews-notice",
      tone: "loading",
      message: messages.loading,
      icons: options.icons,
    });

  const loadErrorTemplate = (message: string): TemplateResult =>
    noticeTemplate({
      part: "reviews-notice",
      tone: "error",
      message,
      action: { label: messages.retry, onClick: () => void loadThread() },
    });

  const listTemplate = (): TemplateResult => html`<ol data-cl-part="reviews-list">
    ${repeat(posts, (post) => post.id, renderReviewItem)}
  </ol>`;

  const emptyTemplate = (): TemplateResult =>
    noticeTemplate({
      part: "reviews-notice",
      tone: "empty",
      message: hasFilters() ? messages.noMatches : messages.empty,
    });

  const loadMore = async (): Promise<void> => {
    if (nextCursor) await loadThread({ cursor: nextCursor });
  };

  const loadMoreTemplate = (): TemplateResult =>
    buttonTemplate({
      label: messages.loadMore,
      busy: loadingMore,
      icons: options.icons,
      onClick: () => void loadMore(),
    });

  const brandingTemplate = (): TemplateResult | typeof nothing =>
    thread?.settings.branding
      ? html`
          <div data-cl-part="reviews-branding">
            <a
              href=${COMMENTS_BRANDING_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label=${messages.brandingLabel}
            >
              ${(server ? brandLogoMarkup : createBrandLogo)("reviews-branding-logo")}
              <span>${messages.branding}</span>
            </a>
          </div>
        `
      : nothing;

  const template = (): TemplateResult => {
    const loaded = !loading && !loadError;
    return html`
      <div data-cl-part="reviews-content">
        ${renderHeader()}
        ${renderToolbar()}
        ${renderAuthBox()}
        ${formStatus ? messageTemplate(formStatus) : nothing}
        ${reportStatus ? messageTemplate(reportStatus) : nothing}
        ${loading ? loadingTemplate() : nothing}
        ${loadError ? loadErrorTemplate(loadError) : nothing}
        ${loaded ? renderComposerArea() : nothing}
        ${loaded ? (posts.length ? listTemplate() : emptyTemplate()) : nothing}
        ${nextCursor ? html`<div>${loadMoreTemplate()}</div>` : nothing}
        ${brandingTemplate()}
      </div>
    `;
  };

  /** A review or a reply, as it is now. */
  const find = (id: string): WidgetPost | undefined =>
    posts.flatMap((post) => [post, ...(post.replies ?? [])]).find((post) => post.id === id) ??
    (viewerReview?.id === id ? viewerReview : undefined);

  /** One part of a review, or of a reply, which has fewer. */
  const postPiece = (name: string, post: WidgetPost): TemplateResult | typeof nothing => {
    const reply = Boolean(post.parentId);
    if (name === "item") return reply ? replyItemTemplate(post) : renderReviewItem(post);
    if (name === "author") return authorTemplate(post);
    if (name === "time") return dateTemplate(post);
    if (!reply) {
      if (name === "replies") return repliesTemplate(post);
      if (name === "reply-form") return replyFormTemplate(post);
      if (name === "report-form") return reportFormTemplate(post);
      if (!isVisible(post)) return nothing;
    }
    switch (name) {
      case "stars":
        return reviewStarsTemplate(post);
      case "avatar":
        return reviewAvatarTemplate(post);
      case "verified":
        return verifiedTemplate(post);
      case "headline":
        return headlineTemplate(post);
      case "body":
        return bodyTemplate(post);
      case "note":
        return post.status === "pending" ? noteText(messages.pending) : maskedNoteTemplate(post);
      case "attachments":
        return attachmentsTemplate(post);
    }
    if (reply) return nothing;
    switch (name) {
      case "like":
        return likeTemplate(post);
      case "reply":
        return replyTemplate(post);
      case "edit":
        return editTemplate(post);
      case "delete":
        return deleteTemplate(post);
      case "report":
        return reportTemplate(post);
      default:
        return nothing;
    }
  };

  /** One part of the widget, for a layout of the app's own. */
  const piece: PieceTemplates = (name, key) => {
    const id = (key as WidgetPost | undefined)?.id;
    if (id !== undefined) {
      const post = find(id);
      return post ? postPiece(name, post) : nothing;
    }
    const loaded = !loading && !loadError;
    switch (name) {
      case "title":
        return headingTag(options.headingLevel ?? 2, messages.title);
      case "average":
        return averageTemplate();
      case "stars":
        return averageStarsTemplate();
      case "count":
        return countTemplate();
      case "breakdown":
        return breakdownTemplate();
      case "filters":
        return filtersTemplate();
      case "sort":
        return sortTemplate();
      case "sign-in":
        return signInTemplate();
      case "sign-out":
        return signOutTemplate();
      case "sign-in-form":
        return renderAuthBox();
      case "status":
        if (loadError) return loadErrorTemplate(loadError);
        return loading ? loadingTemplate() : nothing;
      case "message": {
        const { message } = getState();
        return message ? messageTemplate(message) : nothing;
      }
      case "notice": {
        const reason = cannotReview() ?? (session ? undefined : messages.signInToReview);
        return loaded && reason ? noticeText(reason) : nothing;
      }
      case "own-review":
        return loaded && session && viewerReview && !editingReview && !cannotReview()
          ? ownReviewTemplate(viewerReview)
          : nothing;
      case "list":
        return loaded && posts.length ? listTemplate() : nothing;
      case "empty":
        return loaded && !posts.length ? emptyTemplate() : nothing;
      case "load-more":
        return nextCursor ? loadMoreTemplate() : nothing;
      case "error":
        return formErrorTemplate();
      case "branding":
        return brandingTemplate();
    }
    if (!canReview()) return nothing;
    switch (name) {
      case "form":
        return formTemplate();
      case "rating-input":
        return renderStarPicker();
      case "title-input":
        return titleInputTemplate();
      case "body-input":
        return bodyInputTemplate();
      case "submit":
        return submitTemplate();
      case "cancel":
        return cancelTemplate();
      default:
        return nothing;
    }
  };

  /** A review as it is now, which later changes leave alone. */
  const copyOf = (post: WidgetPost): WidgetPost => ({
    ...post,
    author: { ...post.author, avatarUrl: avatarUrl(post.author.avatarUrl) ?? null },
    replies: post.replies?.map(copyOf),
  });

  const getState = (): ReviewsWidgetState => {
    snapshot ??= {
      status: loading ? "loading" : loadError ? "error" : "loaded",
      reviews: loading || loadError ? [] : posts.map(copyOf),
      summary: summary(),
      sort,
      filters: { rating: filterRating, withMedia: filterWithMedia, verified: filterVerified },
      hasMore: Boolean(nextCursor),
      loadingMore,
      author: session?.author ?? null,
      signingIn: authStep !== "closed" && !session,
      closed: thread?.status === "closed",
      restriction,
      ownReview: viewerReview && copyOf(viewerReview),
      canReview: canReview(),
      editing: Boolean(editingReview),
      draft: editingReview ? editDraft : newDraft,
      submitting: editingReview ? editSaving : submitting,
      error:
        loadError ??
        (editingReview ? editError : formError) ??
        replyError ??
        authError ??
        undefined,
      message: [formStatus, reportStatus].filter(Boolean).join(" ") || undefined,
    };
    return snapshot;
  };

  let stopLazy: (() => void) | undefined;
  let nearViewport = false;

  const redraw = () => {
    if (destroyed) return;
    try {
      container.setAttribute("data-cl-widget", "reviews");
      container.setAttribute("aria-busy", String(loading));
      if (layout) layout.render();
      else render(template(), container);
      syncLocaleAttributes(container, options.locale);
      syncClassNames(container, options.classNames);
    } catch (error) {
      renderWidgetCrashFallback(container, error, options.onError);
    }
  };

  const draw = () => {
    snapshot = undefined;
    redraw();
  };

  const widget: ReviewsWidget = {
    get state() {
      return getState();
    },
    setDraft(draft) {
      changeDraft(draft);
      draw();
    },
    submit,
    edit({ id }) {
      const review = find(id);
      if (review) startEditReview(review);
    },
    cancelEdit,
    async remove({ id }) {
      formError = null;
      const post = find(id);
      if (post) await deleteReview(post);
    },
    async like({ id }) {
      formError = null;
      const post = find(id);
      if (post) await handleToggleLike(post);
    },
    async reply({ id }, body) {
      const post = find(id);
      if (session) return post ? postReply(post, body) : false;
      await handleSignInClick();
      return false;
    },
    async report({ id }, reason = "") {
      formError = null;
      if (session) return reportReview(id, reason);
      await handleSignInClick();
      return false;
    },
    setSort,
    setFilters,
    loadMore,
    signIn: handleSignInClick,
    signOut: handleSignOut,
    update(next: ReviewsWidgetOptions) {
      const prevKey = activeKey;
      options = next;
      messages = resolveReviewsMessages(
        resolveLocaleMessages("reviews", next.locale, next.messages),
      );
      const nextKey = loadKey(next);
      if (nextKey !== prevKey) {
        activeKey = nextKey;
        api = makeApi(next);
        session = readAuthorSession(next.projectId);
        api.session = session?.session;
        tokenSyncedFor = null;
        sort = next.sort ?? "newest";
        filterRating = undefined;
        filterWithMedia = false;
        filterVerified = false;
        editingReview = null;
        if (next.loading === "lazy" && !nearViewport) {
          stopLazy ??= whenNearViewport(container, () => {
            stopLazy = undefined;
            nearViewport = true;
            void (async () => {
              await ensureTokenSession(false);
              await loadThread();
            })();
          });
          return;
        }
        stopLazy?.();
        stopLazy = undefined;
        void (async () => {
          await ensureTokenSession(false);
          await loadThread();
        })();
      } else if (next.loading !== "lazy" && stopLazy) {
        stopLazy();
        stopLazy = undefined;
        nearViewport = true;
        void (async () => {
          await ensureTokenSession(false);
          await loadThread();
        })();
      } else {
        const beforeSession = session?.session;
        void (async () => {
          await ensureTokenSession(false);
          if (session?.session !== beforeSession) await loadThread({ preserve: true });
          else redraw();
        })();
      }
    },
    reload() {
      void loadThread();
    },
    destroy() {
      destroyed = true;
      clearClassNames(container);
      clearLocaleAttributes(container);
      stopLazy?.();
      stopLazy = undefined;
      abortController?.abort();
      unsubscribeLive?.();
      unsubscribeSession?.();
      if (!layout) return;
      container.removeAttribute("aria-busy");
      applySiteTheme(container, undefined);
      layout.use(undefined);
    },
  };

  if (page) {
    const { settings } = page.thread;
    thread = { status: "open", ...page.thread, settings: settings ?? {} } as ReviewsThread;
    posts = publicReviews(page);
    nextCursor = page.nextCursor ?? null;
    loading = false;
  }
  if (server) {
    // A token for this reader signs them in as soon as the widget loads
    const author = options.token && decodeClientToken(options.token)?.claims.a;
    if (author)
      session = { author: { authorId: author.u, name: author.n ?? "" } } as SavedAuthorSession;
    return { widget, template, piece };
  }

  session = readAuthorSession(options.projectId);
  api.session = session?.session;
  unsubscribeSession = subscribeAuthorSession(options.projectId, (next) => {
    session = next;
    api.session = next?.session;
    draw();
  });

  signingIn = !session;
  layout?.use(piece);
  draw();
  const startLoading = () => {
    void (async () => {
      await ensureTokenSession(false);
      signingIn = false;
      await loadThread({ preserve: Boolean(page) });
    })();
  };
  if (options.loading === "lazy" && !page) {
    stopLazy = whenNearViewport(container, () => {
      stopLazy = undefined;
      nearViewport = true;
      startLoading();
    });
  } else {
    nearViewport = true;
    startLoading();
  }

  return { widget, template, piece };
};

export const createReviewsWidget = (
  container: HTMLElement,
  options: ReviewsWidgetOptions,
  onReady?: () => void,
): ReviewsWidget => makeReviews(container, options, { onReady }).widget;

/** What `CalmLensReviews.Root` takes. */
export interface ReviewsRootOptions extends ReviewsWidgetOptions {
  /** An anonymous first page, to show in the server's HTML and until the reader's reviews load. */
  initialPage?: ReviewsInitialPage;
}

/** Runs the widget in `container`, drawing only the parts the app gave a place in `layout`. */
export const createReviewsPieces = (
  container: HTMLElement,
  { initialPage: page, ...options }: ReviewsRootOptions,
  layout: PieceLayout,
): ReviewsWidget => makeReviews(container, options, { layout, page }).widget;

/** The widget's parts as they're first drawn, for a layout of the app's own. */
export const reviewsPieces = ({
  initialPage: page,
  ...options
}: ReviewsRootOptions): PiecesPreview<ReviewsWidgetState> => {
  const { piece, widget } = makeReviews(ServerRoot.element(), options, { composed: true, page });
  return { templates: piece, state: widget.state };
};

/** A first page of reviews as HTML, as its reader sees it, or that it's loading. */
export const reviewsPreviewHtml = (
  options: ReviewsWidgetOptions,
  page?: ReviewsInitialPage,
): string => templateHtml(makeReviews(ServerRoot.element(), options, { page }).template());
