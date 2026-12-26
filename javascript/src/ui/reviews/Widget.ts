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
import { type IconName, iconPath, type WidgetIcons } from "../Icons";
import { SERVER_LOCALE, SERVER_TIME_ZONE } from "../MountedWidget";
import { isSafeHttpUrl, isSafeMediaUrl } from "../SafeUrl";
import { templateHtml } from "../ServerHtml";
import { applySiteTheme } from "../SiteTheme";
import { tokenRequestHeaders } from "../TokenRequest";
import type { UploadControllerOptions } from "../UploadController";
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

export interface ReviewsWidget {
  update(options: ReviewsWidgetOptions): void;
  reload(): void;
  destroy(): void;
}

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

const initials = (name: string): string => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
};

const iconTemplate = (
  name: IconName,
  icons?: WidgetIcons,
  size = 16,
  part?: string,
  extraClass?: boolean,
): TemplateResult => html`
  <svg
    data-cl-part=${part ?? nothing}
    data-cl-filled=${extraClass ? "" : nothing}
    width=${String(size)}
    height=${String(size)}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d=${iconPath(name, icons)} />
  </svg>
`;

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
          size,
          "reviews-star",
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

/** The widget in `container`, or with nowhere to draw, only its HTML: `page`, or that it's loading. */
function makeReviews(
  container: HTMLElement,
  initialOptions: ReviewsWidgetOptions,
  onReady?: () => void,
): ReviewsWidget;
function makeReviews(
  container: undefined,
  initialOptions: ReviewsWidgetOptions,
  onReady: undefined,
  page?: ReviewsInitialPage,
): string;
function makeReviews(
  element: HTMLElement | undefined,
  initialOptions: ReviewsWidgetOptions,
  onReady?: () => void,
  page?: ReviewsInitialPage,
): ReviewsWidget | string {
  // Only what a reader does, or a load, reaches for it, and neither happens on a server.
  const container = element as HTMLElement;
  const server = !element;
  let options: ReviewsWidgetOptions = initialOptions;
  let messages = resolveReviewsMessages(options.messages);
  let destroyed = false;
  let readyFired = false;
  let api = makeApi(options);
  let activeKey = loadKey(options);

  let loading = true;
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
  let draftRating: PostRating | 0 = 0;
  let hoverRating = 0;
  let draftTitle = "";
  let draftBody = "";
  let submitting = false;
  let formError: string | null = null;
  let formStatus: string | null = null;

  let editingReview: WidgetPost | null = null;
  let editRating: PostRating | 0 = 0;
  let editHoverRating = 0;
  let editTitle = "";
  let editBody = "";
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

  const handleSubmitReview = async (event: Event) => {
    event.preventDefault();
    if (submitting || !session) return;
    if (draftRating < 1 || draftRating > 5) {
      formError = messages.ratingRequired;
      draw();
      return;
    }
    const text = draftBody.trim();
    if (!text) return;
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
        rating: draftRating as PostRating,
        ...(options.showTitle !== false && draftTitle.trim() ? { title: draftTitle.trim() } : {}),
      });
      options.onReviewPosted?.(posted);
      draftRating = 0;
      draftTitle = "";
      draftBody = "";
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
    } catch (error) {
      if (error instanceof CommentsApiError && error.code === "post/already-reviewed") {
        await loadThread({ preserve: true });
        return;
      }
      formError =
        error instanceof HumanCheckError ? error.message : reviewsErrorMessage(error, messages);
    } finally {
      submitting = false;
      draw();
    }
  };

  const startEditReview = (review: WidgetPost) => {
    editingReview = review;
    editRating = (review.rating ?? 5) as PostRating;
    editHoverRating = 0;
    editTitle = review.title ?? "";
    editBody = review.body ?? "";
    editError = null;
    formStatus = null;
    formError = null;
    draw();
  };

  const handleSaveEdit = async (event: Event) => {
    event.preventDefault();
    if (!editingReview || editSaving) return;
    if (editRating < 1 || editRating > 5) {
      editError = messages.ratingRequired;
      draw();
      return;
    }
    const text = editBody.trim();
    if (!text) return;
    editSaving = true;
    editError = null;
    draw();
    try {
      const updated = await api.editComment(editingReview.id, text, {
        rating: editRating as PostRating,
        title: options.showTitle === false ? undefined : editTitle.trim() || null,
      });
      editingReview = null;
      viewerReview = updated;
      formStatus = messages.reviewUpdated;
      await loadThread({ preserve: true });
    } catch (error) {
      editError = reviewsErrorMessage(error, messages);
    } finally {
      editSaving = false;
      draw();
    }
  };

  const handleDelete = async (post: WidgetPost) => {
    if (typeof confirm === "function" && !confirm(messages.deleteConfirm)) return;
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
      posts = posts.map((entry) =>
        entry.id === post.id ? { ...entry, liked: result.liked, likes: result.likes } : entry,
      );
      if (viewerReview?.id === post.id) {
        viewerReview = { ...viewerReview, liked: result.liked, likes: result.likes };
      }
      draw();
    } catch (error) {
      formError = reviewsErrorMessage(error, messages);
      draw();
    }
  };

  const handleSubmitReply = async (event: Event, parent: WidgetPost) => {
    event.preventDefault();
    if (!session || replySaving || !replyBody.trim()) return;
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
        body: replyBody.trim(),
      });
      replyingTo = null;
      replyBody = "";
      await loadThread({ preserve: true });
    } catch (error) {
      replyError = reviewsErrorMessage(error, messages);
    } finally {
      replySaving = false;
      draw();
    }
  };

  const handleSubmitReport = async (event: Event, postId: string) => {
    event.preventDefault();
    if (!session) return;
    try {
      await api.reportComment(postId, reportReason.trim() || undefined);
      reportingPost = null;
      reportReason = "";
      reportStatus = messages.reportSubmitted;
      draw();
    } catch (error) {
      formError = reviewsErrorMessage(error, messages);
      draw();
    }
  };

  const renderStarPicker = (
    current: number,
    hover: number,
    onSelect: (value: PostRating) => void,
    onHover: (value: number) => void,
  ): TemplateResult => {
    const active = hover || current;
    return html`
      <div
        data-cl-part="reviews-picker"
        role="radiogroup"
        aria-label=${messages.ratingLabel}
        @mouseleave=${() => onHover(0)}
      >
        ${([1, 2, 3, 4, 5] as const).map((star) => {
          const label =
            star === 1
              ? formatReviewsMessage(messages.starLabelOne, { count: star })
              : formatReviewsMessage(messages.starLabelMany, { count: star });
          return html`
            <button
              type="button"
              role="radio"
              aria-checked=${current === star ? "true" : "false"}
              aria-label=${label}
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
              ${iconTemplate(star <= active ? "starFilled" : "star", options.icons, 22)}
            </button>
          `;
        })}
      </div>
    `;
  };

  const renderHeader = (): TemplateResult => {
    const summary = thread?.ratingSummary ?? EMPTY_SUMMARY;
    const countText =
      summary.count === 1
        ? formatReviewsMessage(messages.reviewCountOne, { count: summary.count })
        : formatReviewsMessage(messages.reviewCount, { count: summary.count });
    const avgLabel =
      summary.count > 0
        ? formatReviewsMessage(messages.ratingValueLabel, { rating: formatAvg(summary.average) })
        : messages.noRatings;

    return html`
      <div data-cl-part="reviews-header">
        <div data-cl-part="reviews-summary">
          ${headingTag(options.headingLevel ?? 2, messages.title)}
          <div data-cl-part="reviews-score-row">
            <span data-cl-part="reviews-average">${formatAvg(summary.average)}</span>
            ${starsTemplate(summary.average, avgLabel, options.icons, 18)}
          </div>
          <p data-cl-part="reviews-count">${countText}</p>
        </div>
        <ul data-cl-part="reviews-histogram" aria-label=${messages.filterLabel}>
          ${([5, 4, 3, 2, 1] as const).map((star) => {
            const count = summary.counts[String(star) as "1" | "2" | "3" | "4" | "5"] ?? 0;
            const pct = summary.count > 0 ? Math.round((count / summary.count) * 100) : 0;
            const starLabel =
              star === 1
                ? formatReviewsMessage(messages.starLabelOne, { count: star })
                : formatReviewsMessage(messages.starLabelMany, { count: star });
            const pressed = filterRating === star;
            return html`
              <li>
                <button
                  type="button"
                  data-cl-part="reviews-bar-row"
                  aria-pressed=${pressed ? "true" : "false"}
                  @click=${() => {
                    filterRating = pressed ? undefined : star;
                    void loadThread({ preserve: true });
                  }}
                >
                  <span>${starLabel}</span>
                  <span data-cl-part="reviews-bar-track" aria-hidden="true">
                    <span data-cl-part="reviews-bar-fill" style=${`width:${pct}%`}></span>
                  </span>
                  <span data-cl-part="reviews-bar-count">${count}</span>
                </button>
              </li>
            `;
          })}
        </ul>
      </div>
    `;
  };

  const renderToolbar = (): TemplateResult => {
    const hasFilters = filterRating !== undefined || filterWithMedia || filterVerified;
    return html`
      <div data-cl-part="reviews-toolbar">
        <div data-cl-part="reviews-filters" role="group" aria-label=${messages.filterLabel}>
          <button
            type="button"
            data-cl-part="reviews-chip"
            aria-pressed=${filterWithMedia ? "true" : "false"}
            @click=${() => {
              filterWithMedia = !filterWithMedia;
              void loadThread({ preserve: true });
            }}
          >
            ${messages.withMedia}
          </button>
          <button
            type="button"
            data-cl-part="reviews-chip"
            aria-pressed=${filterVerified ? "true" : "false"}
            @click=${() => {
              filterVerified = !filterVerified;
              void loadThread({ preserve: true });
            }}
          >
            ${messages.verifiedOnly}
          </button>
          ${
            hasFilters
              ? html`<button
                  type="button"
                  data-cl-part="review-action"
                  @click=${() => {
                    filterRating = undefined;
                    filterWithMedia = false;
                    filterVerified = false;
                    void loadThread({ preserve: true });
                  }}
                >
                  ${messages.clearFilters}
                </button>`
              : nothing
          }
        </div>
        <div data-cl-part="reviews-controls-right">
          <label data-cl-part="reviews-sort">
            <span>${messages.sortLabel}</span>
            <select
              data-cl-part="reviews-select"
              .value=${live(sort)}
              @change=${(e: Event) => {
                sort = (e.target as HTMLSelectElement).value as DiscussionThreadSort;
                void loadThread({ preserve: true });
              }}
            >
              <option value="newest">${messages.sortNewest}</option>
              <option value="top">${messages.sortTop}</option>
              <option value="highest">${messages.sortHighest}</option>
              <option value="lowest">${messages.sortLowest}</option>
            </select>
          </label>
          ${
            session
              ? html`<button type="button" data-cl-button="outline" @click=${() => void handleSignOut()}>
                  ${messages.signOut}
                </button>`
              : html`<button type="button" data-cl-button="outline" @click=${() => void handleSignInClick()}>
                  ${messages.signIn}
                </button>`
          }
        </div>
      </div>
    `;
  };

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
          ${authError ? html`<p data-cl-part="reviews-error" role="alert">${authError}</p>` : nothing}
          <div data-cl-part="reviews-auth-row">
            <button type="submit" data-cl-button="primary" ?disabled=${authBusy}>
              ${messages.sendCode}
            </button>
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
        ${authError ? html`<p data-cl-part="reviews-error" role="alert">${authError}</p>` : nothing}
        <div data-cl-part="reviews-auth-row">
          <button type="submit" data-cl-button="primary" ?disabled=${authBusy}>
            ${messages.verifyCode}
          </button>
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

  const renderComposerArea = (): TemplateResult | typeof nothing => {
    if (thread?.status === "closed") {
      return html`<p data-cl-part="reviews-notice">${messages.closed}</p>`;
    }
    if (restriction) {
      return html`<p data-cl-part="reviews-notice">
        ${restriction.status === "banned" ? messages.restrictedBanned : messages.restrictedSuspended}
      </p>`;
    }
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
    if (editingReview) {
      return html`
        <div data-cl-part="reviews-compose-card">
          <strong>${messages.editYourReview}</strong>
          <form data-cl-part="reviews-form" @submit=${(e: Event) => void handleSaveEdit(e)}>
            <div data-cl-part="reviews-field">
              <span data-cl-part="reviews-label">${messages.ratingLabel}</span>
              ${renderStarPicker(
                editRating,
                editHoverRating,
                (value) => {
                  editRating = value;
                  draw();
                },
                (value) => {
                  editHoverRating = value;
                  draw();
                },
              )}
            </div>
            ${
              options.showTitle !== false
                ? html`
                    <label data-cl-part="reviews-field">
                      <span data-cl-part="reviews-label">${messages.titleLabel}</span>
                      <input
                        type="text"
                        maxlength=${String(POST_TITLE_MAX_LENGTH)}
                        data-cl-part="reviews-input"
                        placeholder=${messages.titlePlaceholder}
                        .value=${live(editTitle)}
                        @input=${(e: Event) => {
                          editTitle = (e.target as HTMLInputElement).value;
                        }}
                      />
                    </label>
                  `
                : nothing
            }
            <label data-cl-part="reviews-field">
              <span data-cl-part="reviews-label">${messages.bodyLabel}</span>
              <textarea
                rows="3"
                required
                maxlength=${String(POST_BODY_MAX_LENGTH)}
                data-cl-part="reviews-input"
                placeholder=${messages.bodyPlaceholder}
                .value=${live(editBody)}
                @input=${(e: Event) => {
                  editBody = (e.target as HTMLTextAreaElement).value;
                }}
              ></textarea>
            </label>
            ${editError ? html`<p data-cl-part="reviews-error" role="alert">${editError}</p>` : nothing}
            <div data-cl-part="reviews-auth-row">
              <button type="submit" data-cl-button="primary" ?disabled=${editSaving}>
                ${messages.saveChanges}
              </button>
              <button
                type="button"
                data-cl-button="outline"
                @click=${() => {
                  editingReview = null;
                  editError = null;
                  draw();
                }}
              >
                ${messages.cancel}
              </button>
            </div>
          </form>
        </div>
      `;
    }
    if (viewerReview) {
      return html`
        <div data-cl-part="reviews-own-banner">
          <span>
            <strong>${messages.yourReview}</strong>
            ${viewerReview.status === "pending" ? html` · ${messages.pending}` : nothing}
            ${
              viewerReview.rating !== null
                ? html` · ${starsTemplate(
                    viewerReview.rating,
                    formatReviewsMessage(messages.ratingValueLabel, {
                      rating: viewerReview.rating,
                    }),
                    options.icons,
                    14,
                  )}`
                : nothing
            }
          </span>
          <button
            type="button"
            data-cl-button="outline"
            @click=${() => startEditReview(viewerReview!)}
          >
            ${messages.editYourReview}
          </button>
        </div>
      `;
    }
    return html`
      <div data-cl-part="reviews-compose-card">
        <strong>${messages.writeReview}</strong>
        <form data-cl-part="reviews-form" @submit=${(e: Event) => void handleSubmitReview(e)}>
          <div data-cl-part="reviews-field">
            <span data-cl-part="reviews-label">${messages.ratingLabel}</span>
            ${renderStarPicker(
              draftRating,
              hoverRating,
              (value) => {
                draftRating = value;
                formError = null;
                draw();
              },
              (value) => {
                hoverRating = value;
                draw();
              },
            )}
          </div>
          ${
            options.showTitle !== false
              ? html`
                  <label data-cl-part="reviews-field">
                    <span data-cl-part="reviews-label">${messages.titleLabel}</span>
                    <input
                      type="text"
                      maxlength=${String(POST_TITLE_MAX_LENGTH)}
                      data-cl-part="reviews-input"
                      placeholder=${messages.titlePlaceholder}
                      .value=${live(draftTitle)}
                      @input=${(e: Event) => {
                        draftTitle = (e.target as HTMLInputElement).value;
                      }}
                    />
                  </label>
                `
              : nothing
          }
          <label data-cl-part="reviews-field">
            <span data-cl-part="reviews-label">${messages.bodyLabel}</span>
            <textarea
              rows="3"
              required
              maxlength=${String(POST_BODY_MAX_LENGTH)}
              data-cl-part="reviews-input"
              placeholder=${messages.bodyPlaceholder}
              .value=${live(draftBody)}
              @input=${(e: Event) => {
                draftBody = (e.target as HTMLTextAreaElement).value;
              }}
            ></textarea>
          </label>
          ${formError ? html`<p data-cl-part="reviews-error" role="alert">${formError}</p>` : nothing}
          <div data-cl-part="reviews-auth-row">
            <button type="submit" data-cl-button="primary" ?disabled=${submitting}>
              ${messages.submit}
            </button>
          </div>
        </form>
      </div>
    `;
  };

  const renderReviewItem = (post: WidgetPost): TemplateResult => {
    const visible =
      post.body !== null &&
      (post.status === "published" ||
        post.status === "limited" ||
        (post.own && post.status === "pending"));
    const avatarUrl = isSafeMediaUrl(post.author.avatarUrl) ? post.author.avatarUrl : null;
    const authorName = visible
      ? post.author.name
      : post.status === "deleted"
        ? messages.deletedPlaceholder
        : messages.removedPlaceholder;

    return html`
      <li>
        <article data-cl-part="review" aria-label=${authorName} data-cl-review-id=${post.id}>
          <header data-cl-part="review-head">
            ${
              visible && post.rating !== null
                ? starsTemplate(
                    post.rating,
                    formatReviewsMessage(messages.ratingValueLabel, { rating: post.rating }),
                    options.icons,
                    15,
                  )
                : nothing
            }
            ${
              visible
                ? html`<span data-cl-part="review-avatar" aria-hidden="true">
                    ${avatarUrl ? html`<img src=${avatarUrl} alt="" />` : initials(post.author.name)}
                  </span>`
                : nothing
            }
            <span data-cl-part="review-author">${authorName}</span>
            ${
              visible && post.verified
                ? html`<span data-cl-part="review-verified">
                    ${iconTemplate("verified", options.icons, 13)}
                    ${messages.verified}
                  </span>`
                : nothing
            }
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
            ${post.createdAt === undefined ? nothing : html`<span data-cl-part="review-date">${formatDate(post.createdAt, server)}</span>`}
            ${
              post.editedAt
                ? html`<span data-cl-part="review-date">(${messages.edited})</span>`
                : nothing
            }
          </header>
          ${visible && post.title ? html`<h3 data-cl-part="review-title">${post.title}</h3>` : nothing}
          ${visible && post.body ? html`<p data-cl-part="review-body">${post.body}</p>` : nothing}
          ${
            visible && post.own && post.masked
              ? html`<p data-cl-part="review-note">${messages.maskedNote}</p>`
              : nothing
          }
          ${
            visible && post.attachments.length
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
              : nothing
          }
          ${
            visible
              ? html`
                  <div data-cl-part="review-actions">
                    ${
                      thread?.settings.reactions && post.status !== "pending"
                        ? html`<button
                            type="button"
                            data-cl-part="review-action"
                            aria-pressed=${post.liked ? "true" : "false"}
                            @click=${() => void handleToggleLike(post)}
                          >
                            ${iconTemplate("like", options.icons, 14)}
                            ${
                              post.likes > 0
                                ? formatReviewsMessage(messages.helpfulCount, { count: post.likes })
                                : messages.helpful
                            }
                          </button>`
                        : nothing
                    }
                    ${
                      options.allowReplies !== false &&
                      thread?.status === "open" &&
                      post.status !== "pending"
                        ? html`<button
                            type="button"
                            data-cl-part="review-action"
                            @click=${() => {
                              if (!session) {
                                void handleSignInClick();
                                return;
                              }
                              replyingTo = replyingTo === post.id ? null : post.id;
                              replyBody = "";
                              replyError = null;
                              draw();
                            }}
                          >
                            ${messages.reply}
                          </button>`
                        : nothing
                    }
                    ${
                      post.own
                        ? html`
                            <button
                              type="button"
                              data-cl-part="review-action"
                              @click=${() => startEditReview(post)}
                            >
                              ${messages.edit}
                            </button>
                            <button
                              type="button"
                              data-cl-part="review-action"
                              @click=${() => void handleDelete(post)}
                            >
                              ${messages.delete}
                            </button>
                          `
                        : session && post.status !== "pending"
                          ? html`<button
                              type="button"
                              data-cl-part="review-action"
                              @click=${() => {
                                reportingPost = reportingPost === post.id ? null : post.id;
                                reportReason = "";
                                draw();
                              }}
                            >
                              ${messages.report}
                            </button>`
                          : nothing
                    }
                  </div>
                `
              : nothing
          }
          ${
            reportingPost === post.id
              ? html`
                  <form data-cl-part="reviews-form" @submit=${(e: Event) => void handleSubmitReport(e, post.id)}>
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
                      <button
                        type="button"
                        data-cl-button="bare"
                        @click=${() => {
                          reportingPost = null;
                          draw();
                        }}
                      >
                        ${messages.cancel}
                      </button>
                    </div>
                  </form>
                `
              : nothing
          }
          ${
            replyingTo === post.id
              ? html`
                  <form data-cl-part="reviews-form" @submit=${(e: Event) => void handleSubmitReply(e, post)}>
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
                    ${replyError ? html`<p data-cl-part="reviews-error" role="alert">${replyError}</p>` : nothing}
                    <div data-cl-part="reviews-auth-row">
                      <button type="submit" data-cl-button="primary" ?disabled=${replySaving}>
                        ${messages.postReply}
                      </button>
                      <button
                        type="button"
                        data-cl-button="bare"
                        @click=${() => {
                          replyingTo = null;
                          draw();
                        }}
                      >
                        ${messages.cancel}
                      </button>
                    </div>
                  </form>
                `
              : nothing
          }
          ${
            options.allowReplies !== false && post.replies?.length
              ? html`
                  <ol data-cl-part="review-replies" aria-label=${messages.replies}>
                    ${post.replies.map(
                      (reply) => html`
                        <li data-cl-part="review-reply">
                          <header data-cl-part="review-head">
                            <span data-cl-part="review-author">${reply.author.name}</span>
                            ${
                              reply.verified
                                ? html`<span data-cl-part="review-verified">
                                    ${iconTemplate("verified", options.icons, 13)}
                                    ${messages.verified}
                                  </span>`
                                : nothing
                            }
                            ${reply.createdAt === undefined ? nothing : html`<span data-cl-part="review-date">${formatDate(reply.createdAt, server)}</span>`}
                          </header>
                          ${reply.body ? html`<p data-cl-part="review-body">${reply.body}</p>` : nothing}
                          ${
                            reply.own && reply.masked && reply.body
                              ? html`<p data-cl-part="review-note">${messages.maskedNote}</p>`
                              : nothing
                          }
                        </li>
                      `,
                    )}
                  </ol>
                `
              : nothing
          }
        </article>
      </li>
    `;
  };

  const template = (): TemplateResult => {
    const hasFilters = filterRating !== undefined || filterWithMedia || filterVerified;
    return html`
      <div data-cl-part="reviews-content">
        ${renderHeader()}
        ${renderToolbar()}
        ${renderAuthBox()}
        ${formStatus ? html`<p data-cl-part="reviews-status" role="status">${formStatus}</p>` : nothing}
        ${reportStatus ? html`<p data-cl-part="reviews-status" role="status">${reportStatus}</p>` : nothing}
        ${loading ? html`<p data-cl-part="reviews-notice" role="status">${messages.loading}</p>` : nothing}
        ${
          loadError
            ? html`
                <div data-cl-part="reviews-notice" role="alert">
                  <p data-cl-part="reviews-error">${loadError}</p>
                  <button type="button" data-cl-button="outline" @click=${() => void loadThread()}>
                    ${messages.retry}
                  </button>
                </div>
              `
            : nothing
        }
        ${!loading && !loadError ? renderComposerArea() : nothing}
        ${
          !loading && !loadError
            ? posts.length
              ? html`<ol data-cl-part="reviews-list">
                  ${repeat(posts, (post) => post.id, renderReviewItem)}
                </ol>`
              : html`<p data-cl-part="reviews-notice">
                  ${hasFilters ? messages.noMatches : messages.empty}
                </p>`
            : nothing
        }
        ${
          nextCursor
            ? html`<div>
                <button
                  type="button"
                  data-cl-button="outline"
                  ?disabled=${loadingMore}
                  @click=${() => void loadThread({ cursor: nextCursor })}
                >
                  ${messages.loadMore}
                </button>
              </div>`
            : nothing
        }
        ${
          thread?.settings.branding
            ? html`
                <div data-cl-part="reviews-branding">
                  <a
                    href=${COMMENTS_BRANDING_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label=${messages.brandingLabel}
                  >
                    ${(element ? createBrandLogo : brandLogoMarkup)("reviews-branding-logo")}
                    <span>${messages.branding}</span>
                  </a>
                </div>
              `
            : nothing
        }
      </div>
    `;
  };

  const draw = () => {
    if (destroyed) return;
    container.setAttribute("data-cl-widget", "reviews");
    container.setAttribute("aria-busy", String(loading));
    render(template(), container);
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
    return templateHtml(template());
  }

  // Nothing is drawn while signing in, so this says there's more to come
  container.setAttribute("aria-busy", "true");
  session = readAuthorSession(options.projectId);
  api.session = session?.session;
  unsubscribeSession = subscribeAuthorSession(options.projectId, (next) => {
    session = next;
    api.session = next?.session;
    draw();
  });

  void (async () => {
    await ensureTokenSession(false);
    await loadThread();
  })();

  return {
    update(next: ReviewsWidgetOptions) {
      const prevKey = activeKey;
      options = next;
      messages = resolveReviewsMessages(next.messages);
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
        void (async () => {
          await ensureTokenSession(false);
          await loadThread();
        })();
      } else {
        const beforeSession = session?.session;
        void (async () => {
          await ensureTokenSession(false);
          if (session?.session !== beforeSession) await loadThread({ preserve: true });
          else draw();
        })();
      }
    },
    reload() {
      void loadThread();
    },
    destroy() {
      destroyed = true;
      abortController?.abort();
      unsubscribeLive?.();
      unsubscribeSession?.();
    },
  };
}

export const createReviewsWidget = (
  container: HTMLElement,
  options: ReviewsWidgetOptions,
  onReady?: () => void,
): ReviewsWidget => makeReviews(container, options, onReady);

/** A first page of reviews as HTML, as its reader sees it, or that it's loading. */
export const reviewsPreviewHtml = (
  options: ReviewsWidgetOptions,
  page?: ReviewsInitialPage,
): string => makeReviews(undefined, options, undefined, page);
