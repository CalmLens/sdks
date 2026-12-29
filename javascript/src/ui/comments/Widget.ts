// The comments widget's core: a thread's comments, the comment box, sign-in, likes, reports,
// edits, live updates and the commenter's own account, rendered via `lit-html` into an element it
// owns the children of. `<calmlens-comments>` and the React, Vue and Svelte components mount it.

import { autoUpdate, computePosition, flip, offset, shift } from "@floating-ui/dom";
import { html, nothing, render, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { repeat } from "lit-html/directives/repeat.js";
import { decodeClientToken } from "../../contract/ClientToken.js";
import {
  AUTHOR_NAME_MAX_LENGTH,
  POST_ATTACHMENTS_MAX,
  POST_BODY_MAX_LENGTH,
  POST_MAX_DEPTH,
  POST_REPORT_REASON_MAX_LENGTH,
} from "../../contract/Discussions";
import { type HumanCheckRequiredDetails, humanCheckAppearance } from "../../contract/HumanCheck";
import { brandLogoMarkup, createBrandLogo } from "../BrandLogo";
import { floatHumanCheckFrame } from "../BrowserHumanCheck";
import { clearClassNames, syncClassNames, type WidgetClassNames } from "../ClassNames";
import { composerTemplate } from "../composer/View";
import { formatDateTime } from "../DateTime";
import { el } from "../Dom";
import { renderWidgetCrashFallback } from "../ErrorFallback";
import { isUploadItemBusy } from "../FileAccept";
import { createIcon, type WidgetIcons } from "../Icons";
import { type WidgetLoading, whenNearViewport } from "../LazyMount";
import {
  clearLocaleAttributes,
  type LocaleInput,
  localeCode,
  resolveLocaleMessages,
  syncLocaleAttributes,
} from "../Locale";
import { bindMentionMenu } from "../MentionMenu";
import { type PiecesPreview, SERVER_LOCALE, SERVER_TIME_ZONE, ServerRoot } from "../MountedWidget";
import { onceDrawn, type PieceLayout, partSelector } from "../Pieces";
import { type MentionOptions, renderRichText } from "../RichText";
import { isSafeHttpUrl, isSafeMediaUrl } from "../SafeUrl";
import { type Markup, templateHtml } from "../ServerHtml";
import { applySiteTheme } from "../SiteTheme";
import { tokenRequestHeaders } from "../TokenRequest";
import type { UploadController, UploadControllerOptions, UploadItem } from "../UploadController";
import {
  avatarTemplate,
  buttonTemplate,
  errorTemplate,
  iconTemplate,
  noticeTemplate,
  spinnerTemplate,
} from "../WidgetTemplates";
import {
  COMMENTS_BRANDING_URL,
  CommentsApi,
  CommentsApiError,
  type CommentsFetch,
  type DiscussionLiveMessage,
  type DiscussionSort,
  humanCheckRequired,
  reportWidgetLoadError,
  type WidgetAuthor,
  type WidgetPost,
  type WidgetPostPage,
} from "./Api";
import { formatPluralCount } from "./Counts";
import { type HumanCheck, HumanCheckError, renderHumanCheck } from "./HumanCheck";
import { mergeLivePost, subscribeToComments } from "./Live";
import {
  type CommentsMessages,
  commentsErrorMessage,
  formatCommentsMessage,
  resolveCommentsMessages,
} from "./Messages";
import type { CommentsInitialPage } from "./Preview";
import {
  readAuthorSession,
  readSignedOut,
  readSignedOutAuthor,
  type SavedAuthorSession,
  subscribeAuthorSession,
  writeAuthorSession,
  writeSignedOut,
} from "./Session";

export type CommentsThread = WidgetPostPage["thread"];

/** A client token (`clct_…`) with author claims, or `null`/`undefined` when signed out. */
export type ClientTokenSource = () =>
  | string
  | null
  | undefined
  | Promise<string | null | undefined>;

const isSsoSession = (session: SavedAuthorSession | undefined) =>
  Boolean(session && (session.token !== undefined || !session.author.authorId.startsWith("athr_")));

export interface CommentsWidgetOptions {
  /** The project's ID, `proj_…`. */
  projectId: string;
  namespace?: string;
  /** Your identifier for the page, such as an article ID or its canonical URL. */
  thread: string;
  /** The page's URL, used in reply emails. */
  url?: string;
  /** The page's title. */
  title?: string;
  /** A client token your server signed for its signed-in user, for single sign-on. Pass `null` when signed out to end any prior SSO session. */
  token?: string | null;
  /** Returns a client token for your page's signed-in user, or nothing when signed out. */
  getToken?: ClientTokenSource;
  /**
   * An endpoint on your server that answers a `POST` of `{ projectId }` with `{ token }`,
   * for single sign-on when `token` and `getToken` aren't given.
   */
  tokenUrl?: string;
  /** The order the thread opens in, instead of the project's. */
  sort?: DiscussionSort;
  /** Heading level (`1`–`6`) for the thread title; defaults to `2` (`<h2>`). */
  headingLevel?: 1 | 2 | 3 | 4 | 5 | 6;
  /** The API's base URL, `https://api.calmlens.com/v1` by default. */
  baseUrl?: string;
  /** Optional explicit page origin forwarded to the API. */
  origin?: string;
  /**
   * The CDN's base URL, `https://cdn.calmlens.com/v1` by default. The email sign-in's human check
   * runs in a page from it.
   */
  cdnBaseUrl?: string;
  /** Replaces some or all of the text the widget shows. */
  messages?: Partial<CommentsMessages>;
  icons?: WidgetIcons;
  classNames?: WidgetClassNames;
  locale?: LocaleInput;
  /** Defers loading the thread and live updates until near the viewport when `"lazy"`. Defaults to `"eager"`. */
  loading?: WidgetLoading;
  /** Renders comment bodies as safe Markdown with autolinked URLs. Defaults to `true`. */
  markdown?: boolean;
  /** Enables `@mention` rendering and optional textarea autocomplete. */
  mentions?: MentionOptions;
  /** Called if rendering throws an unexpected error (crash isolation). */
  onError?: (error: unknown) => void;
  /** Shows new comments as they arrive. Defaults to `true`. */
  live?: boolean;
  /** The reader pressed Sign in on a project whose readers sign in through your page. */
  onSignInRequest?: () => void;
  /** A comment was posted, whatever its status. */
  onCommentPosted?: (comment: WidgetPost) => void;
  /** The signed-in author changed: their profile, or `null` once signed out. */
  onSessionChange?: (author: WidgetAuthor | null) => void;
  /** The thread's comment count changed. */
  onCountChange?: (count: number) => void;
  /**
   * The thread couldn't load, such as `project/origin-not-allowed` when the page's origin isn't one
   * of the project's. Readers see that comments couldn't load; this tells you why.
   */
  onLoadError?: (error: CommentsApiError) => void;
  /** The `fetch` the widget calls, such as a test's. */
  fetch?: CommentsFetch;
  /** The `WebSocket` the live updates use, such as a test's. */
  WebSocket?: typeof WebSocket;
  /**
   * Creates the client the commenter's picture and a comment's attachments upload through. Defaults to `CalmLensAppClient`;
   * tests can return a `MockCalmLensAppClient` from `calmlens/testing` instead.
   */
  createUploadClient?: UploadControllerOptions<File>["createClient"];
}

/** What the comments widget shows, for a layout of your own. */
export interface CommentsWidgetState {
  status: "loading" | "loaded" | "error" | "disabled";
  /**
   * The comments, each with its `replies`. One that was removed or deleted but has replies stays,
   * with a `body` of `null`.
   */
  comments: readonly WidgetPost[];
  /** How many comments the whole thread has. */
  count: number;
  sort: DiscussionSort;
  hasMore: boolean;
  /** The signed-in reader. */
  author: WidgetAuthor | null;
  /** Whether `SignInForm` shows. */
  signingIn: boolean;
  closed: boolean;
  /** The reader's suspension or ban, if they have one. */
  restriction: WidgetPostPage["restriction"];
  /** Whether the reader can write a comment now. */
  canComment: boolean;
  /** What's on its way: comments, by ID, and `post`, `sign-in`, `account` or `more`. */
  busy: readonly string[];
  /** Why something couldn't be done, by the same names as `busy`. */
  errors: Readonly<Record<string, string>>;
}

/** The widget mounted into an element. */
export interface CommentsWidget {
  /** What it shows now: the same object until something changes. */
  readonly state: CommentsWidgetState;
  /**
   * Posts a comment, or a reply to one, and resolves to whether it was posted. A reader who isn't
   * signed in is asked to sign in.
   */
  post(body: string, parent?: WidgetPost): Promise<boolean>;
  /** Changes one of the reader's comments, and resolves to whether it was changed. */
  edit(comment: WidgetPost, body: string): Promise<boolean>;
  /** Deletes one of the reader's comments, without asking first. */
  remove(comment: WidgetPost): Promise<void>;
  /** Likes a comment, or takes the like back. */
  like(comment: WidgetPost): Promise<void>;
  /** Reports a comment, and resolves to whether it was reported. */
  report(comment: WidgetPost, reason?: string): Promise<boolean>;
  setSort(sort: DiscussionSort): Promise<void>;
  loadMore(): Promise<void>;
  /** Loads more of a comment's replies. */
  loadReplies(comment: WidgetPost): Promise<void>;
  /** Signs the reader in with your page's token, or shows `SignInForm` to do it by email. */
  signIn(): Promise<void>;
  signOut(): void;
  /** Shows new options: the thread loads again only when the project, thread or sort changed. */
  update(options: CommentsWidgetOptions): void;
  /** Reloads the thread from the API. */
  reload(): void;
  /** Closes the live connection and empties the element. */
  destroy(): void;
}

/**
 * How tall each thread's widget last was in this page, by project and thread, so the widget made
 * again for a thread (such as on returning to a tab) reserves the same space while it loads.
 */
const MAX_THREAD_HEIGHTS = 100;
const threadHeights = new Map<string, number>();
const threadKey = (options: CommentsWidgetOptions) =>
  JSON.stringify([
    options.baseUrl,
    options.origin,
    options.projectId,
    options.namespace,
    options.thread,
  ]);
const rememberThreadHeight = (key: string, height: number) => {
  if (threadHeights.has(key)) threadHeights.delete(key);
  else if (threadHeights.size >= MAX_THREAD_HEIGHTS) {
    const oldest = threadHeights.keys().next().value;
    if (oldest !== undefined) threadHeights.delete(oldest);
  }
  threadHeights.set(key, height);
};

const sameRecord = <T extends Record<string, unknown>>(
  first: T | undefined,
  second: T | undefined,
): boolean => {
  if (first === second) return true;
  if (!first || !second) return false;
  const keys = Object.keys(first);
  if (keys.length !== Object.keys(second).length) return false;
  for (const key of keys) {
    if (!Object.hasOwn(second, key) || first[key] !== second[key]) return false;
  }
  return true;
};

let ids = 0;
const nextId = (name: string) => `calmlens-comments-${name}-${++ids}`;

/** How long an announcement stays in the live region after it's made. */
const ANNOUNCEMENT_MS = 5000;
const LIVE_BATCH_MS = 80;

type DraftKey = "root" | `reply:${string}` | `edit:${string}` | `report:${string}`;

type SignInStep =
  { step: "idle" } | { step: "email" } | { step: "code"; email: string; sent: boolean };

const SORTS = ["newest", "oldest", "top"] as const satisfies readonly DiscussionSort[];

/** What a busy or failed action is about: a comment, by its ID, or part of the widget. */
const subjectOf = (key: string): string => {
  if (key === "root") return "post";
  if (key === "avatar") return "account";
  return key.replace(/^(?:comment|delete|edit|replies|reply|report):/, "");
};

const isVisible = (comment: WidgetPost) =>
  comment.status === "published" || comment.status === "limited";

const CATEGORY_LABELS: Record<string, string> = {
  sexual: "Sexual content",
  violence: "Violence",
  "self-harm": "Self-harm",
  harassment: "Harassment",
  hate: "Hate",
  "criminal-activity": "Criminal activity",
  "personal-information": "Personal information",
  profanity: "Profanity",
  spam: "Spam",
};

const formatCategoryName = (category: string): string =>
  CATEGORY_LABELS[category] ??
  category
    .split("-")
    .map((part, index) => (index === 0 ? part.charAt(0).toUpperCase() + part.slice(1) : part))
    .join(" ");

const THREAD_URL_MAX_LENGTH = 2048;
const THREAD_TITLE_MAX_LENGTH = 300;

/**
 * The thread's key, page URL and title, as the API accepts them: a relative URL is resolved
 * against the page, one that isn't http(s) or is too long is left out, and a long title is
 * shortened, so page details never stop a comment from posting.
 */
const threadDetails = (options: Pick<CommentsWidgetOptions, "thread" | "url" | "title">) => {
  const thread: { key: string; url?: string; title?: string } = { key: options.thread };
  if (options.url) {
    try {
      const url = new URL(options.url, globalThis.document?.baseURI).href;
      if (/^https?:\/\//.test(url) && url.length <= THREAD_URL_MAX_LENGTH) thread.url = url;
    } catch {
      // Not a URL: the thread is still created without one.
    }
  }
  const title = options.title?.trim().slice(0, THREAD_TITLE_MAX_LENGTH).trim();
  if (title) thread.title = title;
  return thread;
};

const renderHeading = (level: 1 | 2 | 3 | 4 | 5 | 6, id: string, text: string): TemplateResult => {
  switch (level) {
    case 1:
      return html`<h1 data-cl-part="comments-title" id=${id} tabindex="-1" data-cl-focus="heading">${text}</h1>`;
    case 3:
      return html`<h3 data-cl-part="comments-title" id=${id} tabindex="-1" data-cl-focus="heading">${text}</h3>`;
    case 4:
      return html`<h4 data-cl-part="comments-title" id=${id} tabindex="-1" data-cl-focus="heading">${text}</h4>`;
    case 5:
      return html`<h5 data-cl-part="comments-title" id=${id} tabindex="-1" data-cl-focus="heading">${text}</h5>`;
    case 6:
      return html`<h6 data-cl-part="comments-title" id=${id} tabindex="-1" data-cl-focus="heading">${text}</h6>`;
    default:
      return html`<h2 data-cl-part="comments-title" id=${id} tabindex="-1" data-cl-focus="heading">${text}</h2>`;
  }
};

/** What anyone may read of a server's page. What moderation holds back never reaches the HTML. */
const publicPosts = (posts: CommentsInitialPage["posts"], depth = 0): WidgetPost[] =>
  posts.flatMap((post) => {
    const replies = publicPosts(post.replies ?? [], depth + 1);
    const shown = post.status === "published" || post.status === "limited";
    if (!shown && post.body !== null && replies.length === 0) return [];
    return {
      depth,
      editedAt: null,
      attachments: [],
      likes: 0,
      liked: false,
      own: false,
      featured: false,
      replyCount: replies.length,
      ...post,
      body: shown ? post.body : null,
      author: { avatarUrl: null, ...post.author },
      replies,
    } as unknown as WidgetPost;
  });

/** What only some ways of making the widget give it. */
interface CommentsSetup {
  /** Called once when the thread or its error replaces the loading state. */
  onFirstRender?: () => void;
  /** Where the app laid the widget's parts out, unless it uses the widget's own layout. */
  layout?: PieceLayout;
  /** Whether a server draws the parts for a layout of the app's own. */
  composed?: boolean;
  /** Shown until the thread loads. */
  page?: CommentsInitialPage;
}

type AttachmentEntry = {
  bundleId: string;
  limit: number;
  controller: UploadController<File>;
  items: readonly UploadItem<File>[];
};

class CommentsWidgetView implements CommentsWidget {
  readonly #root: HTMLElement;
  readonly #layout: PieceLayout | undefined;
  readonly #composed: boolean;
  #snapshot: CommentsWidgetState | undefined;
  #options!: CommentsWidgetOptions;
  #messages = resolveCommentsMessages();
  #api!: CommentsApi;
  #key?: string;
  #session?: SavedAuthorSession;
  #thread?: CommentsThread;
  #comments: WidgetPost[] = [];
  #byId = new Map<string, WidgetPost>();
  #nextCursor: string | null = null;
  #currentHeightKey?: string;
  /** The signed-in reader's suspension or ban: the comment box gives way to a notice. */
  #restriction: WidgetPostPage["restriction"] = null;
  /** Each comment's replies cursor once its first page of more replies has loaded. */
  #replyCursors = new Map<string, string | null>();
  #sort: DiscussionSort = "newest";
  #state: CommentsWidgetState["status"] = "loading";
  /** Whether the page came with comments, which the first load leaves up. */
  #fromPage = false;
  #showingPage = false;
  #loadErrorReported = false;
  #busy = new Set<string>();
  #drafts = new Map<DraftKey, string>();
  #replyingTo?: string;
  #editing?: string;
  #reporting?: string;
  #confirmingDelete?: string;
  #confirmingAccountDelete = false;
  #signIn: SignInStep = { step: "idle" };
  #emailInput = "";
  #codeInput = "";
  #displayNameInput = "";
  #invalidField: "email" | "code" | undefined;
  /** A form's error, by the form's key. */
  #errors = new Map<string, string>();
  #brokenAvatars = new Set<string>();
  #humanCheck?: HumanCheck;
  readonly #humanCheckSlot!: HTMLElement;
  #signInCheckInteractive = false;
  #signInCheckingHuman = false;
  #signInAttempt = 0;
  /** The human check running before a comment is posted, shared by posts waiting on it. */
  #passing?: Promise<void>;
  #postCheck?: HumanCheck;
  /** The comment box the post check is for, and whether the reader has it to answer now. */
  #postCheckKey: DraftKey = "root";
  #postCheckShown = false;
  #postWaitingHuman?: DraftKey;
  #postCheckCancelled = false;
  #unsubscribe?: () => void;
  #stopSessionSync?: () => void;
  #stopAccountFloat?: () => void;
  #stopCommentMenuFloat?: () => void;
  #load?: AbortController;
  #destroyed = false;
  #mentionMenus = new Map<HTMLTextAreaElement, { destroy(): void }>();
  #tokenTried?: string;
  /** The reader signed out or deleted their account here: only Sign in (or another user's token) signs them in again. */
  #stayedOut = false;
  #stayedOutAuthor: string | null = null;
  #sessionReported = false;
  #pendingLiveCount = 0;
  #liveBatchTimer?: ReturnType<typeof setTimeout>;
  readonly #ids: { heading: string; live: string; accountMenu: string };
  #announcer!: HTMLElement;
  #announcing?: ReturnType<typeof setTimeout>;
  /** What holds the widget's parts: an element of its own, or in the app's layout, the root. */
  #content!: HTMLElement;
  readonly #brandLogo: SVGSVGElement | Markup;
  /** The tick beside each order. A template's would add its spaces to the order's name. */
  #sortTicks: SVGSVGElement[] = [];
  /** The height the loading thread keeps, from its last visit or the thread shown before it. */
  #reserved?: number;
  /** Notes each loaded thread's height (an element being removed has none, so not at the end). */
  #sizes?: ResizeObserver;
  /** An element to focus after the next render, by its `data-cl-focus` key. */
  #focusAfterRender?: string;
  #onFirstRender?: () => void;
  #stopLazy?: () => void;
  #nearViewport = false;
  #accountOpen = false;
  #commentMenuId?: string;

  #attachments = new Map<DraftKey, AttachmentEntry>();
  #startingAttachments = new Map<DraftKey, Promise<AttachmentEntry>>();
  #pendingLikes = new Map<string, { target: boolean; serverLiked: boolean; serverLikes: number }>();

  #avatarUploads?: { uploaderId: string; controller: UploadController<File> };
  #avatarUploading = false;
  #avatarPoll?: ReturnType<typeof setTimeout>;

  constructor(
    root: HTMLElement,
    options: CommentsWidgetOptions,
    { onFirstRender, layout, composed = Boolean(layout), page }: CommentsSetup = {},
  ) {
    this.#onFirstRender = onFirstRender;
    this.#root = root;
    this.#layout = layout;
    this.#composed = composed;
    if (ServerRoot.is(root)) {
      // Only makes HTML: no session is read and nothing is loaded.
      const id = `calmlens-comments-server-${options.thread}`.replace(/[^\w-]/g, "_");
      this.#ids = { heading: id, live: `${id}-live`, accountMenu: `${id}-account` };
      this.#brandLogo = brandLogoMarkup("brand-logo");
      this.#options = options;
      this.#messages = resolveCommentsMessages(
        resolveLocaleMessages("comments", options.locale, options.messages),
      );
      if (!page) return;
      this.#showPage(page, options);
      this.#state = "loaded";
      // A token for this reader signs them in as soon as the widget loads
      if (options.token && this.#thread?.settings.signIn.sso) {
        const author = decodeClientToken(options.token)?.claims.a;
        this.#session = {
          author: {
            authorId: author?.u ?? "",
            name: author?.n ?? "",
            avatar: author?.a ? { url: author.a } : null,
          },
        } as SavedAuthorSession;
      }
      return;
    }
    this.#ids = {
      heading: nextId("heading"),
      live: nextId("live"),
      accountMenu: nextId("account-menu"),
    };
    this.#humanCheckSlot = el("div", { "data-cl-part": "comments-human-check-slot" });
    this.#brandLogo = createBrandLogo("brand-logo");
    root.setAttribute("data-cl-widget", "comments");
    // The live region stays in the page across renders, so announcements are read.
    this.#announcer = el("div", {
      "data-cl-part": "sr",
      id: this.#ids.live,
      role: "status",
      "aria-live": "polite",
    });
    if (layout) {
      this.#content = root;
      root.append(this.#announcer);
    } else {
      root.setAttribute("role", "region");
      root.setAttribute("aria-labelledby", this.#ids.heading);
      this.#content = el("div", { "data-cl-part": "comments-content" });
      root.replaceChildren(this.#content, this.#announcer);
    }
    if (!layout && typeof ResizeObserver !== "undefined") {
      this.#sizes = new ResizeObserver(([entry]) => {
        const height =
          entry?.borderBoxSize?.[0]?.blockSize ?? this.#content.getBoundingClientRect().height;
        if (this.#state === "loaded" && height && this.#currentHeightKey)
          rememberThreadHeight(this.#currentHeightKey, height);
      });
      this.#sizes.observe(this.#content);
    }
    root.addEventListener("keydown", this.#onKeyDown);
    root.addEventListener("focusout", this.#onFocusOut);
    root.ownerDocument.addEventListener("pointerdown", this.#onPointerDown);
    if (page) {
      this.#showPage(page, options);
      this.#fromPage = true;
    }
    this.update(options);
    layout?.use((name, key) => this.piece(name, key));
  }

  /** Shows a page a server read, which anyone may see. */
  #showPage(page: CommentsInitialPage, options: CommentsWidgetOptions) {
    this.#thread = {
      ...page.thread,
      status: page.thread.status ?? "open",
      settings: { sort: "newest", signIn: { sso: true, email: true }, ...page.thread.settings },
    } as CommentsThread;
    this.#sort = options.sort ?? this.#thread.settings.sort;
    this.#comments = publicPosts(page.posts);
    this.#index(this.#comments);
    this.#nextCursor = page.nextCursor ?? null;
  }

  /**
   * The thread as its reader first sees it, signed in if there is a `token` for them, from a page a
   * server read. Without one, it's loading.
   */
  html(): string {
    // Nothing would keep what is typed before the widget takes over, so its box waits for it
    const html = templateHtml(this.#template()).replace("<form", '<form inert aria-hidden="true"');
    return `<div data-cl-part="comments-content">${html}</div>`;
  }

  get state(): CommentsWidgetState {
    this.#snapshot ??= {
      status: this.#state,
      comments: this.#shown ? this.#comments.map((comment) => this.#copy(comment)) : [],
      count: this.#thread?.postCount ?? 0,
      sort: this.#sort,
      hasMore: this.#shown && Boolean(this.#nextCursor),
      author: this.#session?.author ?? null,
      signingIn: this.#signIn.step !== "idle",
      closed: this.#thread?.status === "closed",
      restriction: this.#session ? this.#restriction : null,
      canComment: this.#shown && this.#canComment,
      busy: [
        ...new Set(
          [...this.#busy].filter((key) => !key.startsWith("attach:")).map((key) => subjectOf(key)),
        ),
      ],
      errors: Object.fromEntries(
        [...this.#errors].map(([key, message]) => [subjectOf(key), message]),
      ),
    };
    return this.#snapshot;
  }

  /** A comment as it is now, which later changes leave alone. */
  #copy(comment: WidgetPost): WidgetPost {
    return {
      ...comment,
      author: { ...comment.author, avatarUrl: this.#avatarUrl(comment.author.avatarUrl) ?? null },
      replies: comment.replies?.map((reply) => this.#copy(reply)),
    };
  }

  async post(body: string, parent?: WidgetPost): Promise<boolean> {
    if (!this.#session) {
      await this.#requestSignIn();
      return false;
    }
    const to = parent && this.#find(parent.id);
    const key: DraftKey = to ? `reply:${to.id}` : "root";
    if ((parent && !to) || this.#busy.has(key)) return false;
    this.#drafts.set(key, body);
    await this.#post(key, to);
    // What couldn't be posted is kept.
    return !this.#drafts.has(key);
  }

  async edit({ id }: WidgetPost, body: string): Promise<boolean> {
    const comment = this.#find(id);
    const key: DraftKey = `edit:${id}`;
    if (!comment || this.#busy.has(key)) return false;
    this.#drafts.set(key, body);
    await this.#saveEdit(comment);
    return !this.#drafts.has(key);
  }

  async remove({ id }: WidgetPost): Promise<void> {
    const comment = this.#find(id);
    if (comment) await this.#delete(comment);
  }

  async like({ id }: WidgetPost): Promise<void> {
    const comment = this.#find(id);
    if (comment) await this.#toggleLike(comment);
  }

  async report({ id }: WidgetPost, reason = ""): Promise<boolean> {
    if (!this.#session) {
      await this.#requestSignIn();
      return false;
    }
    const comment = this.#find(id);
    const key: DraftKey = `report:${id}`;
    if (!comment || this.#busy.has(key)) return false;
    this.#drafts.set(key, reason);
    await this.#report(comment);
    return !this.#drafts.has(key);
  }

  setSort(sort: DiscussionSort): Promise<void> {
    return this.#changeSort(sort);
  }

  async loadReplies({ id }: WidgetPost): Promise<void> {
    const comment = this.#find(id);
    if (comment) await this.#loadReplies(comment);
  }

  signIn(): Promise<void> {
    return this.#requestSignIn();
  }

  /** Escape closes an open account menu or comment actions menu and returns focus to its button. */
  readonly #onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    if (this.#accountOpen) {
      event.preventDefault();
      this.#closeAccountMenu(true);
    } else if (this.#commentMenuId) {
      event.preventDefault();
      this.#closeCommentMenu(true);
    }
  };

  /** A click outside an open menu closes it. */
  readonly #onPointerDown = (event: PointerEvent) => {
    const path = event.composedPath();
    if (
      this.#accountOpen &&
      !path.some(
        (node) =>
          node instanceof Element && node.getAttribute("data-cl-part") === "comments-account-menu",
      )
    ) {
      this.#closeAccountMenu(false);
    }
    if (
      this.#commentMenuId &&
      !path.some(
        (node) =>
          node instanceof Element && node.getAttribute("data-cl-part") === "comment-more-menu",
      )
    ) {
      this.#closeCommentMenu(false);
    }
  };

  /** Keyboard focus moving outside an open menu closes it. */
  readonly #onFocusOut = () => {
    if (!this.#accountOpen && !this.#commentMenuId) return;
    queueMicrotask(() => {
      if (this.#destroyed) return;
      const active = this.#root.ownerDocument.activeElement;
      if (!active || active === this.#root.ownerDocument.body) return;
      if (this.#accountOpen) {
        const menu = this.#content.querySelector('[data-cl-part="comments-account-menu"]');
        if (menu && !menu.contains(active)) this.#closeAccountMenu(false);
      }
      if (this.#commentMenuId) {
        const panel = this.#content.querySelector(
          `#${CSS.escape(this.#commentMenuDomId(this.#commentMenuId))}`,
        );
        const menu = panel?.closest('[data-cl-part="comment-more-menu"]');
        if (!menu?.contains(active)) this.#closeCommentMenu(false);
      }
    });
  };

  #closeAccountMenu(returnFocus: boolean) {
    this.#accountOpen = false;
    this.#confirmingAccountDelete = false;
    if (returnFocus) this.#focusAfterRender = "account";
    this.#render();
  }

  #commentMenuDomId(commentId: string): string {
    return `${this.#ids.heading}-more-${commentId}`;
  }

  #closeCommentMenu(returnFocus: boolean) {
    const id = this.#commentMenuId;
    this.#commentMenuId = undefined;
    if (returnFocus && id) this.#focusAfterRender = `more-button:${id}`;
    this.#render();
  }

  #lang(): string | undefined {
    const explicit = localeCode(this.#options.locale);
    if (explicit) return explicit;
    if (ServerRoot.is(this.#root)) return this.#root.lang ?? SERVER_LOCALE;
    return (
      this.#root.closest("[lang]")?.getAttribute("lang") ||
      this.#root.ownerDocument.documentElement?.lang ||
      undefined
    );
  }

  #errorId(key: string): string {
    return `${this.#ids.heading}-err-${key.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
  }

  #isStale(requestKey: string | undefined, signal?: AbortSignal): boolean {
    return this.#destroyed || requestKey !== this.#key || Boolean(signal?.aborted);
  }

  #syncSessionWatcher(projectId: string) {
    this.#stopSessionSync?.();
    this.#stopSessionSync = subscribeAuthorSession(projectId, (nextSession) => {
      if (this.#destroyed || this.#options.projectId !== projectId) return;
      const nextStayedOut = readSignedOut(projectId);
      const nextStayedOutAuthor = readSignedOutAuthor(projectId);
      const explicitSignedOut = this.#options.token === null || this.#options.token === "";
      if (explicitSignedOut && nextSession) {
        this.#stayedOut = nextStayedOut;
        this.#stayedOutAuthor = nextStayedOutAuthor;
        return;
      }
      const changedSession =
        nextSession?.session !== this.#session?.session ||
        nextSession?.author.authorId !== this.#session?.author.authorId ||
        nextSession?.author.name !== this.#session?.author.name ||
        nextSession?.author.avatar?.url !== this.#session?.author.avatar?.url;
      this.#stayedOut = nextStayedOut;
      this.#stayedOutAuthor = nextStayedOutAuthor;
      if (!changedSession) return;
      this.#session = nextSession;
      this.#api.session = nextSession?.session;
      this.#api.humanPass = undefined;
      this.#restriction = null;
      if (!nextSession) {
        this.#tokenTried = undefined;
        for (const key of [...this.#attachments.keys()]) this.#dropAttachments(key);
      }
      this.#signIn = { step: "idle" };
      this.#errors.delete("sign-in");
      this.#notifySessionChange(nextSession?.author ?? null);
      void this.#reload({ checkSso: false });
    });
  }

  update(options: CommentsWidgetOptions): void {
    const previous = this.#options;
    const prevMessages = this.#messages;
    let messagesChanged = false;
    this.#options = options;
    if (
      !previous ||
      !sameRecord(previous.messages, options.messages) ||
      previous.locale !== options.locale
    ) {
      this.#messages = resolveCommentsMessages(
        resolveLocaleMessages("comments", options.locale, options.messages),
      );
      messagesChanged = !previous || !sameRecord(prevMessages, this.#messages);
    }
    const iconsChanged = !previous || !sameRecord(previous.icons, options.icons);
    if (iconsChanged) {
      this.#sortTicks = SORTS.map(() => {
        const icon = createIcon("check", options.icons);
        icon.setAttribute("data-cl-part", "comments-select-check");
        return icon;
      });
    }

    const key = threadKey(options);
    const tokenChanged = options.token !== previous?.token;
    const getTokenChanged = options.getToken !== previous?.getToken;
    const tokenUrlChanged = options.tokenUrl !== previous?.tokenUrl;
    const ssoRemoved = Boolean(
      options.token === null ||
        options.token === "" ||
        ((previous?.token || previous?.getToken || previous?.tokenUrl) &&
          !options.token &&
          !options.getToken &&
          !options.tokenUrl),
    );
    if (key !== this.#key) {
      const shown = this.#currentHeightKey ? threadHeights.get(this.#currentHeightKey) : undefined;
      this.#key = key;
      this.#currentHeightKey = key;
      this.#reserved = threadHeights.get(key) ?? shown;
      const projectChanged =
        previous?.namespace !== options.namespace ||
        previous?.projectId !== options.projectId ||
        previous?.baseUrl !== options.baseUrl ||
        previous?.origin !== options.origin;
      if (projectChanged) {
        this.#api = new CommentsApi({
          projectId: options.projectId,
          namespace: options.namespace,
          baseUrl: options.baseUrl,
          origin: options.origin,
          fetch: options.fetch,
        });
        this.#session = readAuthorSession(options.projectId);
        this.#stayedOut = readSignedOut(options.projectId);
        this.#stayedOutAuthor = readSignedOutAuthor(options.projectId);
        this.#api.session = this.#session?.session;
        this.#tokenTried = undefined;
        this.#sessionReported = false;
        this.#brokenAvatars.clear();
        this.#syncSessionWatcher(options.projectId);
      }
      if (ssoRemoved) this.#tokenTried = undefined;
      if (options.loading === "lazy" && !this.#nearViewport && !this.#fromPage) {
        if (!this.#stopLazy) {
          this.#stopLazy = whenNearViewport(this.#root, () => {
            this.#stopLazy = undefined;
            this.#nearViewport = true;
            void this.#reload({ ssoRemoved });
          });
        }
        return;
      }
      this.#stopLazy?.();
      this.#stopLazy = undefined;
      void this.#reload({ ssoRemoved });
      return;
    }

    if (previous.sort !== options.sort) {
      if (
        this.#thread &&
        !tokenChanged &&
        !getTokenChanged &&
        !tokenUrlChanged &&
        Boolean(options.live ?? true) === Boolean(previous?.live ?? true) &&
        (this.#state === "loaded" || (this.#state === "loading" && this.#comments.length))
      ) {
        void this.#changeSort(options.sort ?? this.#thread.settings.sort);
      } else {
        if (ssoRemoved) this.#tokenTried = undefined;
        void this.#reload({ ssoRemoved });
      }
      return;
    }

    if (tokenChanged || getTokenChanged || tokenUrlChanged) {
      if (ssoRemoved) this.#tokenTried = undefined;
      if (this.#state !== "error" && this.#state !== "disabled") {
        void this.#trySingleSignOn(ssoRemoved).then((changed) => {
          if (changed) void this.#reload({ checkSso: false });
        });
      }
    }
    if (Boolean(options.live ?? true) !== Boolean(previous?.live ?? true)) this.#connect();
    if (options.loading !== "lazy" && this.#stopLazy) {
      this.#stopLazy();
      this.#stopLazy = undefined;
      this.#nearViewport = true;
      void this.#reload({ ssoRemoved });
      return;
    }
    const visualChanged =
      messagesChanged ||
      iconsChanged ||
      options.classNames !== previous?.classNames ||
      options.headingLevel !== previous?.headingLevel ||
      Boolean(options.getToken || options.tokenUrl || options.onSignInRequest) !==
        Boolean(previous?.getToken || previous?.tokenUrl || previous?.onSignInRequest);
    if (visualChanged) this.#render();
  }

  reload(): void {
    void this.#reload();
  }

  destroy(): void {
    this.#destroyed = true;
    for (const menu of this.#mentionMenus.values()) menu.destroy();
    this.#mentionMenus.clear();
    clearClassNames(this.#root);
    clearLocaleAttributes(this.#root);
    this.#stopLazy?.();
    this.#stopLazy = undefined;
    this.#sizes?.disconnect();
    this.#stopSessionSync?.();
    this.#stopSessionSync = undefined;
    this.#stopAccountFloat?.();
    this.#stopAccountFloat = undefined;
    this.#stopCommentMenuFloat?.();
    this.#stopCommentMenuFloat = undefined;
    this.#commentMenuId = undefined;
    this.#root.removeEventListener("keydown", this.#onKeyDown);
    this.#root.removeEventListener("focusout", this.#onFocusOut);
    this.#root.ownerDocument.removeEventListener("pointerdown", this.#onPointerDown);
    clearTimeout(this.#avatarPoll);
    clearTimeout(this.#liveBatchTimer);
    clearTimeout(this.#announcing);
    this.#avatarUploads?.controller.clear();
    this.#avatarUploads = undefined;
    this.#startingAttachments.clear();
    this.#pendingLikes.clear();
    for (const key of [...this.#attachments.keys()]) this.#dropAttachments(key);
    this.#load?.abort();
    this.#disconnect();
    this.#humanCheck?.remove();
    this.#humanCheck = undefined;
    this.#humanCheckSlot.replaceChildren();
    this.#signInCheckInteractive = false;
    this.#signInCheckingHuman = false;
    this.#postWaitingHuman = undefined;
    this.#postCheck?.remove();
    this.#root.removeAttribute("data-cl-state");
    applySiteTheme(this.#root, undefined);
    if (this.#layout) {
      this.#announcer.remove();
      this.#layout.use(undefined);
      return;
    }
    this.#root.replaceChildren();
    this.#root.removeAttribute("data-cl-widget");
    this.#root.removeAttribute("role");
    this.#root.removeAttribute("aria-labelledby");
  }

  // ------ Loading

  #startLoad() {
    this.#load?.abort();
    this.#busy.delete("more");
    this.#errors.delete("more");
    this.#load = new AbortController();
    return this.#load;
  }

  async #reload({
    checkSso = true,
    ssoRemoved = false,
  }: {
    checkSso?: boolean;
    ssoRemoved?: boolean;
  } = {}) {
    const requestKey = this.#key;
    const abort = this.#startLoad();
    this.#state = "loading";
    this.#loadErrorReported = false;
    this.#showingPage = this.#fromPage;
    this.#fromPage = false;
    if (!this.#showingPage) {
      this.#comments = [];
      this.#byId.clear();
      this.#nextCursor = null;
    }
    this.#pendingLikes.clear();
    this.#replyCursors.clear();
    this.#commentMenuId = undefined;
    this.#disconnect();
    this.#render();
    let sso: Promise<boolean> | undefined;
    try {
      const list = () =>
        this.#api.listComments({
          thread: this.#options.thread,
          sort: this.#options.sort ?? this.#thread?.settings.sort,
          signal: abort.signal,
        });
      const listWithRetry = async () => {
        try {
          return await list();
        } catch (error) {
          if (!this.#session || !isSessionError(error)) throw error;
          this.#setSession(undefined);
          this.#tokenTried = undefined;
          await this.#trySingleSignOn(false, true);
          if (this.#isStale(requestKey, abort.signal)) return undefined;
          return await list();
        }
      };
      if (checkSso) {
        sso = this.#trySingleSignOn(ssoRemoved, true);
        await sso;
        if (this.#isStale(requestKey, abort.signal)) return;
      }
      const page = await listWithRetry();
      if (!page || this.#isStale(requestKey, abort.signal)) return;
      this.#thread = page.thread;
      this.#sort = this.#options.sort ?? page.thread.settings.sort;
      this.#comments = page.posts;
      this.#byId.clear();
      this.#index(page.posts);
      this.#nextCursor = page.nextCursor;
      this.#restriction = page.restriction;
      this.#state = "loaded";
      applySiteTheme(this.#root, page.thread.settings.theme, page.thread.settings.font);
      this.#options.onCountChange?.(page.thread.postCount);
      this.#connect();
    } catch (error) {
      if (this.#isStale(requestKey, abort.signal)) return;
      await sso?.catch(() => false);
      if (this.#isStale(requestKey, abort.signal)) return;
      if (error instanceof CommentsApiError && error.code === "discussions/disabled") {
        this.#state = "disabled";
      } else {
        this.#handleSessionError(error);
        this.#state = "error";
        if (!this.#loadErrorReported) {
          this.#loadErrorReported = true;
          reportWidgetLoadError(error, "couldn't load", this.#options.onLoadError);
        }
      }
    } finally {
      if (sso && !this.#isStale(requestKey, abort.signal) && !this.#sessionReported) {
        const saved = this.#session;
        if (saved && this.#state === "loaded" && this.#options.onSessionChange) {
          void this.#reportRestoredSession(saved, abort.signal);
        } else {
          this.#notifySessionChange(saved?.author ?? null);
        }
      }
    }
    if (this.#isStale(requestKey, abort.signal)) return;
    this.#reserved = undefined;
    this.#render();
    this.#onFirstRender?.();
    this.#onFirstRender = undefined;
  }

  async #reconcile() {
    if (this.#destroyed || this.#state !== "loaded") return;
    const requestKey = this.#key;
    const signal = this.#load?.signal;
    try {
      const page = await this.#api.listComments({
        thread: this.#options.thread,
        sort: this.#sort,
        signal,
      });
      if (this.#isStale(requestKey, signal)) return;
      this.#thread = page.thread;
      this.#restriction = page.restriction;
      this.#options.onCountChange?.(page.thread.postCount);
      for (const incoming of page.posts) {
        const existing = this.#find(incoming.id);
        if (existing) {
          Object.assign(existing, {
            masked: undefined,
            ...incoming,
            replies: existing.replies ?? incoming.replies,
          });
        } else if (isVisible(incoming)) {
          this.#insert(incoming);
        }
      }
      this.#sortComments();
      this.#render();
    } catch {
      // Silent background sync after live reconnect; keep current view intact.
    }
  }

  async #changeSort(sort: DiscussionSort) {
    if (sort === this.#sort) return;
    const requestKey = this.#key;
    const abort = this.#startLoad();
    this.#sort = sort;
    this.#syncSort();
    this.#state = "loading";
    this.#loadErrorReported = false;
    if (this.#layout) this.#render();
    this.#root.setAttribute("aria-busy", "true");
    try {
      const page = await this.#api.listComments({
        thread: this.#options.thread,
        sort,
        signal: abort.signal,
      });
      if (this.#isStale(requestKey, abort.signal)) return;
      this.#thread = page.thread;
      this.#comments = page.posts;
      this.#byId.clear();
      this.#index(page.posts);
      this.#nextCursor = page.nextCursor;
      this.#restriction = page.restriction;
      this.#replyCursors.clear();
      this.#state = "loaded";
    } catch {
      if (this.#isStale(requestKey, abort.signal)) return;
      this.#state = "error";
    }
    if (!this.#isStale(requestKey, abort.signal)) this.#render();
  }

  async loadMore(): Promise<void> {
    if (this.#state !== "loaded" || !this.#nextCursor || this.#busy.has("more")) return;
    const requestKey = this.#key;
    const signal = this.#load?.signal;
    this.#busy.add("more");
    this.#render();
    try {
      const page = await this.#api.listComments({
        thread: this.#options.thread,
        sort: this.#sort,
        cursor: this.#nextCursor,
        signal,
      });
      if (this.#isStale(requestKey, signal)) return;
      const added = page.posts.filter((comment) => !this.#byId.has(comment.id));
      this.#comments.push(...added);
      this.#index(added);
      this.#nextCursor = page.nextCursor;
      if (added[0]) this.#focusAfterRender = `comment:${added[0].id}`;
    } catch (error) {
      if (this.#isStale(requestKey, signal)) return;
      this.#errors.set("more", commentsErrorMessage(this.#messages, codeOf(error)));
    }
    this.#busy.delete("more");
    if (!this.#isStale(requestKey, signal)) this.#render();
  }

  async #loadReplies(comment: WidgetPost) {
    const key = `replies:${comment.id}`;
    if (this.#busy.has(key)) return;
    const requestKey = this.#key;
    const signal = this.#load?.signal;
    this.#busy.add(key);
    this.#render();
    try {
      const page = await this.#api.listComments({
        thread: this.#options.thread,
        sort: "oldest",
        parentId: comment.id,
        cursor: this.#replyCursors.get(comment.id) ?? undefined,
        signal,
      });
      if (this.#isStale(requestKey, signal)) return;
      const replies = (comment.replies ??= []);
      const added = page.posts.filter((reply) => !this.#byId.has(reply.id));
      replies.push(...added);
      this.#index(added);
      this.#replyCursors.set(comment.id, page.nextCursor);
      if (added[0]) this.#focusAfterRender = `comment:${added[0].id}`;
    } catch (error) {
      if (this.#isStale(requestKey, signal)) return;
      this.#errors.set(key, commentsErrorMessage(this.#messages, codeOf(error)));
    }
    this.#busy.delete(key);
    if (!this.#isStale(requestKey, signal)) this.#render();
  }

  // ------ Live updates

  #connect() {
    this.#disconnect();
    const Socket = this.#options.WebSocket ?? globalThis.WebSocket;
    if (this.#destroyed || !(this.#options.live ?? true) || !Socket || this.#state !== "loaded") {
      return;
    }
    this.#unsubscribe = subscribeToComments(
      this.#api.liveUrl(this.#options.thread),
      Socket,
      (message) => this.#receive(message),
      { onReconnect: () => void this.#reconcile() },
    );
  }

  #disconnect() {
    this.#unsubscribe?.();
    this.#unsubscribe = undefined;
  }

  #headingText(count = this.#thread?.postCount ?? 0) {
    if (!this.#thread) return this.#messages.title;
    return formatPluralCount(
      count,
      this.#messages,
      { singular: "commentCountOne", plural: "commentCount" },
      this.#lang(),
    );
  }

  #queueLiveAnnouncement() {
    this.#pendingLiveCount += 1;
    clearTimeout(this.#liveBatchTimer);
    this.#liveBatchTimer = setTimeout(() => {
      const count = this.#pendingLiveCount;
      this.#pendingLiveCount = 0;
      if (!this.#destroyed && count > 0) {
        this.#announce(
          formatPluralCount(
            count,
            this.#messages,
            { singular: "newCommentsOne", plural: "newComments" },
            this.#lang(),
          ),
        );
      }
    }, LIVE_BATCH_MS);
  }

  #receive(message: DiscussionLiveMessage) {
    if (message.type === "count") {
      if (this.#thread) this.#thread = { ...this.#thread, postCount: message.postCount };
      this.#options.onCountChange?.(message.postCount);
    } else if (message.type === "thread") {
      if (this.#thread) this.#thread = { ...this.#thread, status: message.status };
    } else if (message.type === "removed") {
      this.#removeComment(message.postId, "removed");
    } else if (message.type === "post") {
      const existing = this.#find(message.post.id);
      if (existing) {
        const orderChanged =
          existing.featured !== message.post.featured || existing.status !== message.post.status;
        Object.assign(existing, mergeLivePost(existing, message.post));
        if (orderChanged && !existing.parentId) this.#sortComments();
      } else {
        const comment = {
          ...message.post,
          own: message.post.author.authorId === this.#session?.author.authorId,
        };
        if (isVisible(comment) && this.#insert(comment)) this.#queueLiveAnnouncement();
      }
    }
    this.#render();
  }

  // ------ The comment tree

  #index(comments: WidgetPost[]) {
    for (const comment of comments) {
      this.#byId.set(comment.id, comment);
      if (comment.replies) this.#index(comment.replies);
    }
  }

  #find(id: string): WidgetPost | undefined {
    return this.#byId.get(id);
  }

  #parentList(comment: WidgetPost): WidgetPost[] | undefined {
    if (!comment.parentId) return this.#comments;
    const parent = this.#find(comment.parentId);
    if (!parent) return undefined;
    return (parent.replies ??= []);
  }

  #sortComments() {
    const sort = this.#sort;
    this.#comments.sort(
      (a, b) =>
        Number(b.featured) - Number(a.featured) ||
        Number(a.status === "limited") - Number(b.status === "limited") ||
        (sort === "top"
          ? b.likes - a.likes || b.createdAt - a.createdAt
          : sort === "oldest"
            ? a.createdAt - b.createdAt
            : b.createdAt - a.createdAt) ||
        a.id.localeCompare(b.id),
    );
  }

  /** Adds a comment where it belongs; false when its parent isn't shown. */
  #insert(comment: WidgetPost): boolean {
    const list = this.#parentList(comment);
    if (!list) return false;
    if (comment.parentId) {
      list.push(comment);
      const parent = this.#find(comment.parentId);
      if (parent && isVisible(comment)) parent.replyCount += 1;
    } else {
      if (this.#sort === "oldest" && this.#nextCursor && !comment.featured) return false;
      list.push(comment);
      this.#sortComments();
    }
    this.#index([comment]);
    return true;
  }

  /** Takes a comment out, or leaves a placeholder when it has replies. */
  #removeComment(id: string, status: "removed" | "deleted") {
    const comment = this.#find(id);
    if (!comment) return;
    const list = this.#parentList(comment);
    if (comment.replies?.length || comment.replyCount > 0) {
      Object.assign(comment, { status, body: null, attachments: [] });
      return;
    }
    if (list) list.splice(list.indexOf(comment), 1);
    this.#byId.delete(id);
    if (comment.parentId) {
      const parent = this.#find(comment.parentId);
      if (parent && isVisible(comment)) parent.replyCount = Math.max(0, parent.replyCount - 1);
    }
  }

  // ------ Signing in

  async #resolveTokenUrl(signal?: AbortSignal): Promise<string | null | undefined> {
    const { tokenUrl, projectId, fetch: customFetch } = this.#options;
    if (!tokenUrl) return undefined;
    const fetchFn =
      customFetch ?? ((url: string, init: RequestInit) => globalThis.fetch(url, init));
    const response = await fetchFn(tokenUrl, {
      method: "POST",
      headers: tokenRequestHeaders(tokenUrl),
      body: JSON.stringify({ projectId }),
      credentials: "same-origin",
      signal,
    });
    const body = (await response.json().catch(() => ({}))) as { token?: unknown };
    if (!response.ok) {
      throw new CommentsApiError(
        "client-token/refused",
        `Your token endpoint answered ${response.status}`,
        response.status,
      );
    }
    return typeof body.token === "string" ? body.token : null;
  }

  /** Follows your page's sign-in; resolves whether the signed-in reader changed. */
  async #trySingleSignOn(ssoRemoved = false, throwOnFatalLoadError = false): Promise<boolean> {
    const requestKey = this.#key;
    const { token, tokenUrl } = this.#options;
    const hasTokenSource = Boolean(this.#options.getToken || tokenUrl);
    const before = this.#session?.author.authorId;
    try {
      const signedInThroughSite = isSsoSession(this.#session);
      if (!this.#session && this.#stayedOut && !this.#stayedOutAuthor) return false;
      const explicitSignedOut = token === null || token === "";
      const asked =
        !explicitSignedOut && !token && hasTokenSource && (!this.#session || signedInThroughSite);
      const source = explicitSignedOut
        ? undefined
        : (token ??
          (asked
            ? this.#options.getToken
              ? await this.#options.getToken()
              : await this.#resolveTokenUrl(this.#load?.signal)
            : undefined));
      if (
        this.#isStale(requestKey) ||
        this.#options.token !== token ||
        Boolean(this.#options.getToken || this.#options.tokenUrl) !== hasTokenSource
      )
        return false;
      if (!source) {
        if ((asked || ssoRemoved || explicitSignedOut) && isSsoSession(this.#session)) {
          const ended = this.#session!.session;
          this.#setSession(undefined);
          await this.#api.endSession(ended).catch(() => {});
          if (!this.#isStale(requestKey)) this.#render();
          return !this.#isStale(requestKey);
        }
        return false;
      }
      if (source === this.#tokenTried) return false;
      const authorClaims = decodeClientToken(source)?.claims.a;
      if (!this.#session && this.#stayedOut) {
        if (shouldStaySignedOutForToken(this.#stayedOut, this.#stayedOutAuthor, authorClaims?.u)) {
          return false;
        }
        this.#stayedOut = false;
        this.#stayedOutAuthor = null;
        writeSignedOut(this.#options.projectId, false);
      }
      const fromToken = authorClaims?.n
        ? { name: authorClaims.n, avatarUrl: authorClaims.a ?? null }
        : undefined;
      this.#tokenTried = source;
      if (this.#session && authorClaims && this.#session.author.authorId === authorClaims.u) {
        const known = this.#session.token;
        if (known?.name !== fromToken?.name || known?.avatarUrl !== fromToken?.avatarUrl)
          void this.#syncProfile(source, fromToken);
        return false;
      }
      const authenticated = await this.#api.signInWithToken(source, {
        silent: true,
        signal: this.#load?.signal,
      });
      if (
        this.#isStale(requestKey) ||
        this.#options.token !== token ||
        Boolean(this.#options.getToken || this.#options.tokenUrl) !== hasTokenSource
      )
        return false;
      this.#setSession({
        ...authenticated,
        token: fromToken,
      });
    } catch (error) {
      if (this.#isStale(requestKey)) return false;
      if (this.#state === "error" || this.#state === "disabled") return false;
      const code = codeOf(error);
      if (code && FATAL_LOAD_ERRORS.has(code)) {
        if (throwOnFatalLoadError) throw error;
        if (code !== "discussions/disabled" && !this.#loadErrorReported) {
          if (this.#state === "loading") this.#loadErrorReported = true;
          this.#errors.set("sign-in", commentsErrorMessage(this.#messages, code));
          reportWidgetLoadError(error, "sign-in failed", this.#options.onLoadError);
        }
        return false;
      }
      if (code !== "author/erased") {
        this.#errors.set("sign-in", commentsErrorMessage(this.#messages, code));
        reportWidgetLoadError(error, "sign-in failed", this.#options.onLoadError);
      }
    }
    if (!this.#isStale(requestKey)) this.#render();
    return this.#session?.author.authorId !== before;
  }

  /** Refreshes the reader's profile from a newer token; a failure keeps the profile they have. */
  async #syncProfile(token: string, fromToken: SavedAuthorSession["token"]) {
    const requestKey = this.#key;
    try {
      const author = await this.#api.syncProfile(token, { signal: this.#load?.signal });
      if (
        this.#isStale(requestKey) ||
        !this.#session ||
        this.#session.author.authorId !== author.authorId
      )
        return;
      this.#session = { ...this.#session, token: fromToken };
      this.#updateAuthor(author);
      this.#render();
    } catch (error) {
      if (this.#isStale(requestKey)) return;
      this.#handleSessionError(error);
      this.#render();
    }
  }

  // Refresh cached counts without holding up the thread or overwriting a newer session.
  async #reportRestoredSession(saved: SavedAuthorSession, signal: AbortSignal) {
    const author = await this.#api.getMe({ signal }).catch(() => undefined);
    if (signal.aborted || this.#session !== saved || this.#sessionReported) return;
    if (author && author.authorId === saved.author.authorId) {
      this.#updateAuthor(author);
      this.#render();
    } else {
      this.#notifySessionChange(saved.author);
    }
  }

  #notifySessionChange(author: WidgetAuthor | null) {
    this.#sessionReported = true;
    this.#options.onSessionChange?.(author);
  }

  #setSession(session: SavedAuthorSession | undefined) {
    this.#signInAttempt += 1;
    this.#session = session;
    this.#restriction = null;
    if (!session) this.#tokenTried = undefined;
    if (session && this.#stayedOut) {
      this.#stayedOut = false;
      this.#stayedOutAuthor = null;
      writeSignedOut(this.#options.projectId, false);
    }
    this.#api.session = session?.session;
    this.#api.humanPass = undefined;
    clearTimeout(this.#avatarPoll);
    if (!session) {
      this.#accountOpen = false;
      this.#confirmingAccountDelete = false;
      for (const key of [...this.#attachments.keys()]) this.#dropAttachments(key);
    }
    writeAuthorSession(this.#options.projectId, session);
    this.#signIn = { step: "idle" };
    this.#emailInput = "";
    this.#codeInput = "";
    this.#displayNameInput = "";
    this.#invalidField = undefined;
    this.#errors.delete("sign-in");
    this.#notifySessionChange(session?.author ?? null);
  }

  /** An expired or ended session signs the reader out. */
  #handleSessionError(error: unknown) {
    if (isSessionError(error) && this.#session) this.#setSession(undefined);
  }

  async #requestSignIn() {
    this.#signInAttempt += 1;
    const requestKey = this.#key;
    const { signIn } = this.#thread?.settings ?? { signIn: { sso: true, email: true } };
    if (signIn.sso && (this.#options.token || this.#options.getToken || this.#options.tokenUrl)) {
      this.#tokenTried = undefined;
      const token =
        this.#options.token ??
        (this.#options.getToken ? await this.#options.getToken() : await this.#resolveTokenUrl());
      if (this.#isStale(requestKey)) return;
      if (token) {
        this.#tokenTried = token;
        const authorClaims = decodeClientToken(token)?.claims.a;
        try {
          const authenticated = await this.#api.signInWithToken(token);
          if (this.#isStale(requestKey)) return;
          this.#setSession({
            ...authenticated,
            token: authorClaims?.n
              ? { name: authorClaims.n, avatarUrl: authorClaims.a ?? null }
              : undefined,
          });
        } catch (error) {
          if (this.#isStale(requestKey)) return;
          this.#errors.set("sign-in", commentsErrorMessage(this.#messages, codeOf(error)));
        }
        this.#render();
        return;
      }
    }
    if (signIn.sso && this.#options.onSignInRequest && !signIn.email) {
      this.#options.onSignInRequest();
      return;
    }
    if (signIn.email) {
      this.#signIn = { step: "email" };
      this.#emailInput = "";
      this.#codeInput = "";
      this.#displayNameInput = "";
      this.#invalidField = undefined;
      this.#errors.delete("sign-in");
      this.#focusAfterRender = "email";
      this.#render();
    } else {
      this.#options.onSignInRequest?.();
    }
  }

  async #sendCode(email: string) {
    const trimmed = email.trim();
    if (!trimmed.includes("@")) {
      this.#invalidField = "email";
      this.#errors.set("sign-in", this.#messages.emailInvalid);
      this.#focusAfterRender = "email";
      this.#render();
      return;
    }
    const requestKey = this.#key;
    const attempt = ++this.#signInAttempt;
    this.#invalidField = undefined;
    this.#errors.delete("sign-in");
    this.#busy.add("sign-in");
    this.#signInCheckingHuman = Boolean(this.#humanCheck);
    this.#render();
    try {
      let turnstileToken: string | undefined;
      if (this.#humanCheck) {
        try {
          turnstileToken = await this.#humanCheck.token();
        } catch (error) {
          if (this.#signInAttempt !== attempt || this.#signIn.step !== "email") return;
          this.#humanCheck?.remove();
          this.#humanCheck = undefined;
          this.#humanCheckSlot.replaceChildren();
          throw error;
        } finally {
          if (this.#signInAttempt === attempt) {
            this.#signInCheckingHuman = false;
            this.#signInCheckInteractive = false;
          }
        }
        if (
          this.#isStale(requestKey) ||
          this.#signInAttempt !== attempt ||
          this.#signIn.step !== "email"
        )
          return;
        this.#humanCheck.reset();
        this.#render();
      }
      if (
        this.#isStale(requestKey) ||
        this.#signInAttempt !== attempt ||
        this.#signIn.step !== "email"
      )
        return;
      await this.#api.sendEmailCode(trimmed, turnstileToken);
      if (
        this.#isStale(requestKey) ||
        this.#signInAttempt !== attempt ||
        this.#signIn.step !== "email"
      )
        return;
      this.#humanCheck?.remove();
      this.#humanCheck = undefined;
      this.#humanCheckSlot.replaceChildren();
      this.#signInCheckInteractive = false;
      this.#signInCheckingHuman = false;
      this.#signIn = { step: "code", email: trimmed, sent: true };
      this.#codeInput = "";
      this.#displayNameInput = "";
      this.#errors.delete("sign-in");
      this.#focusAfterRender = "code";
      this.#announce(formatCommentsMessage(this.#messages.codeSent, { email: trimmed }));
    } catch (error) {
      if (
        this.#isStale(requestKey) ||
        this.#signInAttempt !== attempt ||
        this.#signIn.step !== "email"
      )
        return;
      this.#errors.set("sign-in", commentsErrorMessage(this.#messages, codeOf(error)));
    } finally {
      if (this.#signInAttempt === attempt) {
        this.#busy.delete("sign-in");
        if (!this.#isStale(requestKey)) this.#render();
      }
    }
  }

  #enterExistingCode(email: string) {
    const trimmed = email.trim();
    if (!trimmed.includes("@")) {
      this.#invalidField = "email";
      this.#errors.set("sign-in", this.#messages.emailInvalid);
      this.#focusAfterRender = "email";
      this.#render();
      return;
    }
    this.#signInAttempt += 1;
    this.#humanCheck?.remove();
    this.#humanCheck = undefined;
    this.#humanCheckSlot.replaceChildren();
    this.#signInCheckInteractive = false;
    this.#signInCheckingHuman = false;
    this.#busy.delete("sign-in");
    this.#invalidField = undefined;
    this.#errors.delete("sign-in");
    this.#codeInput = "";
    this.#displayNameInput = "";
    this.#signIn = { step: "code", email: trimmed, sent: false };
    this.#focusAfterRender = "code";
    this.#render();
  }

  async #verifyCode(email: string, code: string, name: string) {
    const trimmedCode = code.trim();
    if (!trimmedCode) {
      this.#invalidField = "code";
      this.#errors.set("sign-in", this.#messages.codeInvalid);
      this.#focusAfterRender = "code";
      this.#render();
      return;
    }
    const requestKey = this.#key;
    const attempt = ++this.#signInAttempt;
    this.#invalidField = undefined;
    this.#errors.delete("sign-in");
    this.#busy.add("sign-in");
    this.#render();
    let completed = false;
    try {
      const authenticated = await this.#api.signInWithEmail({
        email,
        code: trimmedCode,
        ...(name.trim() ? { name: name.trim() } : {}),
      });
      if (this.#isStale(requestKey) || this.#signInAttempt !== attempt) return;
      this.#busy.delete("sign-in");
      this.#setSession(authenticated);
      this.#focusAfterRender = "composer";
      this.#announce(
        formatCommentsMessage(this.#messages.signedInAs, {
          name: this.#session?.author.name ?? "",
        }),
      );
      completed = true;
    } catch (error) {
      if (this.#isStale(requestKey) || this.#signInAttempt !== attempt) return;
      this.#errors.set("sign-in", commentsErrorMessage(this.#messages, codeOf(error)));
    } finally {
      if (completed || this.#signInAttempt === attempt) {
        this.#busy.delete("sign-in");
        if (!this.#isStale(requestKey)) this.#render();
      }
    }
  }

  signOut(): void {
    const authorId = this.#session?.author.authorId;
    const ended = this.#session?.session;
    if (ended) this.#api.endSession(ended).catch(() => {});
    this.#stayOut(authorId);
    this.#setSession(undefined);
    void this.#reload();
  }

  #stayOut(authorId?: string) {
    this.#stayedOut = true;
    this.#stayedOutAuthor = authorId || null;
    writeSignedOut(this.#options.projectId, authorId || true);
  }

  // ------ Acting on comments

  async #post(key: DraftKey, parent?: WidgetPost) {
    const body = (this.#drafts.get(key) ?? "").trim();
    if (this.#busy.has(key)) return;
    if (!body) {
      this.#errors.set(key, this.#messages.commentEmpty);
      this.#focusAfterRender = key === "root" ? "composer" : key;
      this.#render();
      return;
    }
    const requestKey = this.#key;
    this.#busy.add(key);
    this.#errors.delete(key);
    this.#announce("");
    this.#render();
    try {
      const bundleId = await this.#uploadedAttachments(key);
      if (this.#isStale(requestKey)) return;
      const send = () =>
        this.#api.postComment({
          thread: threadDetails(this.#options),
          ...(parent ? { parentId: parent.id } : {}),
          body,
          ...(bundleId ? { bundleId } : {}),
        });
      if (this.#passing) {
        this.#postWaitingHuman = key;
        this.#render();
        try {
          await this.#passing.catch(() => undefined);
        } finally {
          if (this.#postWaitingHuman === key) this.#postWaitingHuman = undefined;
        }
        if (this.#isStale(requestKey) || this.#postCheckCancelled) {
          this.#busy.delete(key);
          if (!this.#isStale(requestKey)) this.#render();
          return;
        }
      }
      let comment: WidgetPost;
      try {
        comment = await send();
      } catch (error) {
        const required = humanCheckRequired(error);
        if (!required) throw error;
        this.#postWaitingHuman = key;
        this.#render();
        try {
          await this.#passHumanCheck(required, key);
        } finally {
          if (this.#postWaitingHuman === key) this.#postWaitingHuman = undefined;
        }
        if (this.#isStale(requestKey)) return;
        comment = await send();
      }
      if (this.#isStale(requestKey)) return;
      this.#options.onCommentPosted?.(comment);
      this.#dropAttachments(key);
      if (comment.status === "removed") {
        const categories = comment.removedCategories?.filter((category) => category.length > 0);
        this.#errors.set(
          key,
          categories?.length
            ? `${this.#messages.refused} (${categories.map(formatCategoryName).join(", ")})`
            : this.#messages.refused,
        );
        this.#focusAfterRender = `error:${key}`;
      } else {
        this.#drafts.delete(key);
        if (parent) this.#replyingTo = undefined;
        const arrived = this.#find(comment.id);
        if (arrived) Object.assign(arrived, { ...comment, replies: arrived.replies });
        else this.#insert(comment);
        if (!arrived && isVisible(comment) && this.#thread) {
          this.#thread = { ...this.#thread, postCount: this.#thread.postCount + 1 };
          this.#options.onCountChange?.(this.#thread.postCount);
        }
        this.#focusAfterRender = `comment:${comment.id}`;
        this.#announce(
          comment.status === "pending"
            ? this.#messages.pendingNote
            : comment.status === "limited"
              ? this.#messages.limitedNote
              : this.#messages.posted,
        );
      }
    } catch (error) {
      if (this.#isStale(requestKey)) return;
      if (this.#postCheckCancelled && error instanceof HumanCheckError) {
        this.#busy.delete(key);
        this.#render();
        return;
      }
      this.#handleSessionError(error);
      if (error instanceof CommentsApiError && error.code === "author/restricted") {
        this.#restriction = error.details as WidgetPostPage["restriction"];
        this.#announce(this.#messages["author/restricted"]);
      } else if (error instanceof CommentsApiError && error.code === "post-attachments/not-found") {
        this.#dropAttachments(key);
      }
      this.#errors.set(key, commentsErrorMessage(this.#messages, codeOf(error)));
      this.#focusAfterRender = `error:${key}`;
    }
    this.#busy.delete(key);
    if (!this.#isStale(requestKey)) this.#render();
  }

  #prepareHumanCheck(key: DraftKey) {
    const mode = this.#thread?.settings.humanCheck;
    if (!mode || mode === "off" || !this.#session || this.#passing || this.#api.hasHumanPass())
      return;
    // Signed in with a token whose signer let it skip the check, for automated tests.
    if (this.#session.skipHumanCheck) return;
    this.#passHumanCheck({ mode, action: "discussion-post" }, key).catch(() => undefined);
  }

  #cancelPostHumanCheck() {
    if (!this.#postCheck) return;
    this.#postCheckCancelled = true;
    const key = this.#postWaitingHuman ?? this.#postCheckKey;
    this.#postCheck.remove();
    this.#postCheck = undefined;
    this.#postWaitingHuman = undefined;
    this.#postCheckShown = false;
    this.#busy.delete(key);
    this.#focusAfterRender = key === "root" ? "composer" : key;
    this.#render();
  }

  #passHumanCheck(required: HumanCheckRequiredDetails, key: DraftKey): Promise<void> {
    this.#postCheckKey = key;
    this.#postCheckCancelled = false;
    this.#passing ??= (async () => {
      let floating: ReturnType<typeof floatHumanCheckFrame> | undefined;
      const show = () => {
        if (this.#postCheckShown || this.#destroyed) return;
        this.#postCheckShown = true;
        this.#render();
        floating?.show();
        this.#announce(this.#messages.humanCheckPrompt);
      };
      const check = renderHumanCheck({
        cdnBaseUrl: this.#options.cdnBaseUrl,
        theme: this.#root.dataset.clScheme === "dark" ? "dark" : "light",
        title: this.#messages.humanCheck,
        action: required.action,
        appearance: humanCheckAppearance(required.mode),
        onInteractive: () => {
          if (floating) show();
        },
      });
      this.#postCheck = check;
      floating = floatHumanCheckFrame(check.frame, {
        title: this.#messages.humanCheck,
        anchor: () => this.#content.querySelector('[data-cl-part="comments-human-check-space"]'),
        over: true,
        onCancel: () => this.#cancelPostHumanCheck(),
      });
      if (check.frame.dataset.clInteractive !== undefined) show();
      try {
        await this.#api.createHumanPass(await check.token());
      } finally {
        check.remove();
        floating.remove();
        this.#postCheck = undefined;
        this.#passing = undefined;
        if (this.#postCheckShown) {
          this.#postCheckShown = false;
          if (!this.#destroyed) this.#render();
        }
      }
    })();
    return this.#passing;
  }

  async #saveEdit(comment: WidgetPost) {
    const key: DraftKey = `edit:${comment.id}`;
    const body = (this.#drafts.get(key) ?? "").trim();
    if (this.#busy.has(key)) return;
    if (!body) {
      this.#errors.set(key, this.#messages.commentEmpty);
      this.#focusAfterRender = key;
      this.#render();
      return;
    }
    const requestKey = this.#key;
    this.#busy.add(key);
    this.#errors.delete(key);
    this.#announce("");
    this.#render();
    try {
      const updated = await this.#api.editComment(comment.id, body);
      if (this.#isStale(requestKey)) return;
      Object.assign(comment, { masked: undefined, ...updated, replies: comment.replies });
      this.#drafts.delete(key);
      this.#editing = undefined;
      this.#focusAfterRender = `comment:${comment.id}`;
      this.#announce(this.#messages.updated);
    } catch (error) {
      if (this.#isStale(requestKey)) return;
      this.#handleSessionError(error);
      const code = codeOf(error);
      this.#errors.set(
        key,
        code === "post/edit-refused"
          ? this.#messages.editRefused
          : commentsErrorMessage(this.#messages, code),
      );
      this.#focusAfterRender = `error:${key}`;
    }
    this.#busy.delete(key);
    if (!this.#isStale(requestKey)) this.#render();
  }

  async #delete(comment: WidgetPost) {
    const key = `delete:${comment.id}`;
    if (this.#busy.has(key)) return;
    const requestKey = this.#key;
    this.#busy.add(key);
    this.#render();
    try {
      await this.#api.deleteComment(comment.id);
      if (this.#isStale(requestKey)) return;
      const shown = this.#find(comment.id);
      const wasVisible = Boolean(shown && isVisible(shown));
      this.#removeComment(comment.id, "deleted");
      this.#confirmingDelete = undefined;
      if (wasVisible && this.#thread) {
        this.#thread = {
          ...this.#thread,
          postCount: Math.max(0, this.#thread.postCount - 1),
        };
        this.#options.onCountChange?.(this.#thread.postCount);
      }
      this.#focusAfterRender = "heading";
      this.#announce(this.#messages.deleted);
    } catch (error) {
      if (this.#isStale(requestKey)) return;
      this.#handleSessionError(error);
      if (error instanceof CommentsApiError && error.code === "author/restricted") {
        this.#restriction = error.details as WidgetPostPage["restriction"];
        this.#announce(this.#messages["author/restricted"]);
      }
      this.#errors.set(
        `comment:${comment.id}`,
        commentsErrorMessage(this.#messages, codeOf(error)),
      );
    }
    this.#busy.delete(key);
    if (!this.#isStale(requestKey)) this.#render();
  }

  async #toggleLike(comment: WidgetPost) {
    if (!this.#session) return void this.#requestSignIn();
    if (comment.own || this.#restriction) return;
    const requestKey = this.#key;
    const targetLiked = !comment.liked;
    const active = this.#pendingLikes.get(comment.id);
    const serverBaseline = active ?? {
      target: targetLiked,
      serverLiked: comment.liked,
      serverLikes: comment.likes,
    };
    serverBaseline.target = targetLiked;
    // Optimistic update: update in place and coalesce any clicks that arrive while in flight.
    comment.liked = targetLiked;
    comment.likes = Math.max(
      0,
      serverBaseline.serverLikes +
        (targetLiked !== serverBaseline.serverLiked ? (targetLiked ? 1 : -1) : 0),
    );
    this.#errors.delete(`comment:${comment.id}`);
    this.#render();
    if (active) return;

    this.#pendingLikes.set(comment.id, serverBaseline);
    try {
      let sent: boolean;
      do {
        sent = serverBaseline.target;
        const result = await this.#api.setLike(comment.id, sent);
        if (this.#isStale(requestKey)) return;
        serverBaseline.serverLiked = result.liked;
        serverBaseline.serverLikes = result.likes;
      } while (serverBaseline.target !== sent);
      comment.liked = serverBaseline.serverLiked;
      comment.likes = serverBaseline.serverLikes;
    } catch (error) {
      if (this.#isStale(requestKey)) return;
      comment.liked = serverBaseline.serverLiked;
      comment.likes = serverBaseline.serverLikes;
      this.#handleSessionError(error);
      if (error instanceof CommentsApiError && error.code === "author/restricted") {
        this.#restriction = error.details as WidgetPostPage["restriction"];
        this.#announce(this.#messages["author/restricted"]);
      }
      this.#errors.set(
        `comment:${comment.id}`,
        commentsErrorMessage(this.#messages, codeOf(error)),
      );
    } finally {
      this.#pendingLikes.delete(comment.id);
    }
    if (!this.#isStale(requestKey)) this.#render();
  }

  async #report(comment: WidgetPost) {
    const key: DraftKey = `report:${comment.id}`;
    if (this.#busy.has(key)) return;
    const requestKey = this.#key;
    this.#busy.add(key);
    this.#render();
    try {
      await this.#api.reportComment(comment.id, this.#drafts.get(key)?.trim() || undefined);
      if (this.#isStale(requestKey)) return;
      this.#drafts.delete(key);
      this.#reporting = undefined;
      this.#focusAfterRender = `comment:${comment.id}`;
      this.#announce(this.#messages.reported);
    } catch (error) {
      if (this.#isStale(requestKey)) return;
      this.#handleSessionError(error);
      this.#errors.set(key, commentsErrorMessage(this.#messages, codeOf(error)));
    }
    this.#busy.delete(key);
    if (!this.#isStale(requestKey)) this.#render();
  }

  // ------ The commenter's account

  async #setReplyEmails(replyEmails: boolean) {
    if (this.#busy.has("account")) return;
    const requestKey = this.#key;
    this.#busy.add("account");
    this.#errors.delete("account");
    this.#render();
    try {
      const author = await this.#api.updateMe({ replyEmails });
      if (this.#isStale(requestKey)) return;
      this.#updateAuthor(author);
    } catch (error) {
      if (this.#isStale(requestKey)) return;
      this.#handleSessionError(error);
      this.#errors.set("account", commentsErrorMessage(this.#messages, codeOf(error)));
    }
    this.#busy.delete("account");
    if (!this.#isStale(requestKey)) this.#render();
  }

  async #downloadData() {
    if (this.#busy.has("account")) return;
    const requestKey = this.#key;
    this.#busy.add("account");
    this.#render();
    try {
      const data = await this.#api.exportMe();
      if (this.#isStale(requestKey)) return;
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
      );
      const link = el("a", { href: url, download: "calmlens-comments-data.json", hidden: true });
      this.#root.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      if (this.#isStale(requestKey)) return;
      this.#handleSessionError(error);
      this.#errors.set("account", commentsErrorMessage(this.#messages, codeOf(error)));
    }
    this.#busy.delete("account");
    if (!this.#isStale(requestKey)) this.#render();
  }

  async #deleteAccount() {
    if (this.#busy.has("account")) return;
    const requestKey = this.#key;
    this.#busy.add("account");
    this.#render();
    try {
      const authorId = this.#session?.author.authorId;
      await this.#api.deleteMe();
      if (this.#isStale(requestKey)) return;
      this.#confirmingAccountDelete = false;
      this.#stayOut(authorId);
      this.#setSession(undefined);
      this.#announce(this.#messages.accountDeleted);
      await this.#reload();
    } catch (error) {
      if (this.#isStale(requestKey)) return;
      this.#handleSessionError(error);
      this.#errors.set("account", commentsErrorMessage(this.#messages, codeOf(error)));
    }
    this.#busy.delete("account");
    if (!this.#isStale(requestKey)) this.#render();
  }

  // ------ A comment's pictures and videos

  /** The comment box's attachments, deduplicating concurrent starts on the same draft key. */
  async #attachmentsFor(key: DraftKey): Promise<AttachmentEntry> {
    const existing = this.#attachments.get(key);
    if (existing) return existing;
    const pending = this.#startingAttachments.get(key);
    if (pending) return pending;

    const start = (async () => {
      const requestKey = this.#key;
      const started = await this.#api.startAttachments();
      if (this.#isStale(requestKey)) {
        throw new DOMException("Aborted", "AbortError");
      }
      const { createAttachmentQueue } = await import("./Uploads");
      if (this.#isStale(requestKey)) {
        throw new DOMException("Aborted", "AbortError");
      }
      const controller = createAttachmentQueue(this.#options, started);
      const attachments: AttachmentEntry = {
        bundleId: started.bundleId,
        limit: started.tokens.length,
        controller,
        items: [],
      };
      this.#attachments.set(key, attachments);
      controller.subscribe((snapshot) => {
        const changed =
          snapshot.items.length !== attachments.items.length ||
          snapshot.items.some((item, index) => item.stage !== attachments.items[index]?.stage);
        attachments.items = snapshot.items;
        if (changed && !this.#destroyed && this.#attachments.get(key) === attachments)
          this.#render();
      });
      return attachments;
    })().finally(() => {
      this.#startingAttachments.delete(key);
    });
    this.#startingAttachments.set(key, start);
    return start;
  }

  async #attach(key: DraftKey, files: File[]) {
    const requestKey = this.#key;
    this.#errors.delete(key);
    this.#busy.add(`attach:${key}`);
    this.#render();
    try {
      const attachments = await this.#attachmentsFor(key);
      if (this.#isStale(requestKey)) return;
      const room = attachments.limit - attachments.items.length;
      if (files.length > room) {
        this.#errors.set(key, commentsErrorMessage(this.#messages, "post-attachments/too-many"));
      }
      attachments.controller.addFiles(files.slice(0, Math.max(0, room)));
    } catch (error) {
      if (this.#isStale(requestKey)) return;
      this.#handleSessionError(error);
      this.#errors.set(key, commentsErrorMessage(this.#messages, codeOf(error)));
    }
    this.#busy.delete(`attach:${key}`);
    if (!this.#isStale(requestKey)) this.#render();
  }

  async #uploadedAttachments(key: DraftKey): Promise<string | undefined> {
    const attachments = this.#attachments.get(key);
    if (!attachments) return undefined;
    const settled = (items: readonly UploadItem<File>[]) =>
      items.every((item) => item.stage === "complete" || item.stage === "failed");
    if (!settled(attachments.items)) {
      await new Promise<void>((resolve) => {
        const stop = attachments.controller.subscribe((snapshot) => {
          if (this.#destroyed || this.#attachments.get(key) !== attachments) {
            queueMicrotask(() => stop());
            resolve();
            return;
          }
          if (!settled(snapshot.items)) return;
          queueMicrotask(() => stop());
          resolve();
        });
      });
    }
    return attachments.items.some((item) => item.stage === "complete" && item.assetId)
      ? attachments.bundleId
      : undefined;
  }

  #dropAttachments(key: DraftKey) {
    this.#startingAttachments.delete(key);
    const attachments = this.#attachments.get(key);
    if (!attachments) return;
    this.#attachments.delete(key);
    attachments.controller.clear();
  }

  #attachmentsTemplate(comment: WidgetPost): TemplateResult | typeof nothing {
    if (comment.body === null || this.#isEditing(comment) || !comment.attachments?.length)
      return nothing;
    const m = this.#messages;
    return html`<div data-cl-part="comment-attachments">${comment.attachments.map((attachment) => {
      const safeUrl = isSafeHttpUrl(attachment.url) ? attachment.url : undefined;
      const safePreview = isSafeMediaUrl(attachment.previewUrl) ? attachment.previewUrl : undefined;
      if (attachment.type === "video") {
        return html`<video
          data-cl-part="comment-attachment"
          src=${safeUrl ?? nothing}
          poster=${safePreview ?? nothing}
          controls
          preload="metadata"
          aria-label=${m.attachmentVideo}
          data-cl-asset-id=${attachment.assetId}
          data-testid=${`comment.${comment.id}.attachment.${attachment.assetId}`}
        ></video>`;
      }
      return html`<a
        data-cl-part="comment-attachment"
        href=${safeUrl ?? nothing}
        target="_blank"
        rel="noopener noreferrer"
        data-cl-asset-id=${attachment.assetId}
        data-testid=${`comment.${comment.id}.attachment.${attachment.assetId}`}
      >${
        safePreview
          ? html`<img
            src=${safePreview}
            alt=${m.attachmentImage}
            loading="lazy"
            referrerpolicy="no-referrer"
          />`
          : m.attachmentImage
      }</a>`;
    })}</div>`;
  }

  // ------ The commenter's picture

  #updateAuthor(author: WidgetAuthor) {
    if (!this.#session) return;
    this.#session = { ...this.#session, author };
    writeAuthorSession(this.#options.projectId, this.#session);
    this.#notifySessionChange(author);
  }

  async #changeAvatar(change: () => Promise<WidgetAuthor>, announcement?: string) {
    const requestKey = this.#key;
    this.#busy.add("avatar");
    this.#errors.delete("avatar");
    this.#render();
    try {
      const author = await change();
      if (this.#isStale(requestKey)) return;
      this.#updateAuthor(author);
      if (announcement) this.#announce(announcement);
      this.#watchAvatar();
    } catch (error) {
      if (this.#isStale(requestKey)) return;
      this.#handleSessionError(error);
      this.#errors.set("avatar", commentsErrorMessage(this.#messages, codeOf(error)));
    }
    this.#busy.delete("avatar");
    if (!this.#isStale(requestKey)) this.#render();
  }

  #watchAvatar(attempt = 0) {
    clearTimeout(this.#avatarPoll);
    if (this.#destroyed || attempt >= 40) return;
    if (this.#session?.author.avatar?.status !== "pending") return;
    const requestKey = this.#key;
    this.#avatarPoll = setTimeout(async () => {
      try {
        const author = await this.#api.getMe();
        if (this.#isStale(requestKey)) return;
        this.#updateAuthor(author);
      } catch (error) {
        if (!this.#isStale(requestKey)) this.#handleSessionError(error);
        return;
      }
      this.#render();
      this.#watchAvatar(attempt + 1);
    }, 2000);
  }

  async #avatarController(uploaderId: string) {
    if (this.#avatarUploads?.uploaderId === uploaderId) return this.#avatarUploads.controller;
    const { createAvatarQueue } = await import("./Uploads");
    const settled = () => {
      this.#avatarUploading = false;
      this.#busy.delete("avatar");
    };
    const controller = createAvatarQueue(this.#options, uploaderId, {
      token: async () => (await this.#api.avatarUploadToken()).token,
      onUploaded: ({ assetId }) => {
        settled();
        void this.#changeAvatar(() => this.#api.setAvatar(assetId), this.#messages.avatarUpdated);
      },
      onRejected: () => {
        settled();
        this.#errors.set("avatar", this.#messages.avatarBlocked);
        if (!this.#destroyed) this.#render();
      },
      onFailed: (item) => {
        settled();
        this.#errors.set("avatar", commentsErrorMessage(this.#messages, item.errorCode));
        if (!this.#destroyed) this.#render();
      },
    });
    this.#avatarUploads = { uploaderId, controller };
    return controller;
  }

  async #uploadAvatar(uploaderId: string, file: File) {
    const requestKey = this.#key;
    this.#avatarUploading = true;
    this.#busy.add("avatar");
    this.#errors.delete("avatar");
    this.#focusAfterRender = "avatar-change";
    this.#render();
    try {
      const controller = await this.#avatarController(uploaderId);
      if (this.#isStale(requestKey)) return;
      controller.clear();
      controller.addFiles([file]);
    } catch (error) {
      if (this.#isStale(requestKey)) return;
      this.#avatarUploading = false;
      this.#busy.delete("avatar");
      this.#errors.set("avatar", commentsErrorMessage(this.#messages, codeOf(error)));
      this.#render();
    }
  }

  #avatarSettingsTemplate(author: WidgetAuthor): TemplateResult | typeof nothing {
    const uploaderId = this.#thread?.settings.avatarUploaderId;
    if (!uploaderId) return nothing;
    const m = this.#messages;
    const status = author.avatar?.status;
    const busy = this.#busy.has("avatar");
    const note = this.#avatarUploading
      ? m.avatarUploading
      : status === "pending"
        ? m.avatarPending
        : status === "blocked" && !this.#errors.has("avatar")
          ? m.avatarBlocked
          : null;
    return html`
      <div data-cl-part="comments-avatar-settings" role="group" aria-label=${m.avatar}>
        <span data-cl-part="composer-thumbnail">${this.#avatarTemplate({
          name: author.name,
          avatarUrl: author.avatar?.url ?? null,
        })}${busy ? spinnerTemplate(this.#options.icons) : nothing}</span>
        <div data-cl-part="comments-avatar-controls">
          <div data-cl-part="comments-buttons">
            <button
              type="button"
              data-cl-button="bare"
              data-cl-part="comments-action"
              data-cl-focus="avatar-change"
              ?disabled=${busy}
              @click=${(event: MouseEvent) => {
                const container = (event.currentTarget as HTMLElement).closest(
                  '[data-cl-part="comments-avatar-settings"]',
                );
                container?.querySelector<HTMLInputElement>('input[type="file"]')?.click();
              }}
            >${m.avatarChange}</button>
            ${
              author.avatar
                ? html`<button
                  type="button"
                  data-cl-button="bare"
                  data-cl-part="comments-action"
                  data-cl-focus="avatar-remove"
                  ?disabled=${busy}
                  @click=${() => void this.#changeAvatar(() => this.#api.deleteAvatar())}
                >${m.avatarRemove}</button>`
                : nothing
            }
          </div>
          ${
            note
              ? html`<p
                data-cl-part=${this.#avatarUploading ? "sr" : "comments-avatar-note"}
                role="status"
              >${note}</p>`
              : nothing
          }
          ${this.#errorTemplate("avatar")}
        </div>
        <input
          type="file"
          accept="image/*"
          hidden
          tabindex="-1"
          @change=${(event: Event) => {
            const input = event.currentTarget as HTMLInputElement;
            const file = input.files?.[0];
            input.value = "";
            if (file) void this.#uploadAvatar(uploaderId, file);
          }}
        />
      </div>
    `;
  }

  // ------ Rendering

  #announce(text: string) {
    this.#announcer.textContent = "";
    clearTimeout(this.#announcing);
    this.#announcing = setTimeout(() => {
      if (this.#destroyed) return;
      this.#announcer.textContent = text;
      this.#announcing = setTimeout(() => {
        if (!this.#destroyed) this.#announcer.textContent = "";
      }, ANNOUNCEMENT_MS);
    }, 50);
  }

  #syncAccountFloat() {
    this.#stopAccountFloat?.();
    this.#stopAccountFloat = undefined;

    const panel = this.#content.querySelector<HTMLElement>(`#${CSS.escape(this.#ids.accountMenu)}`);
    const toggle = this.#content.querySelector<HTMLElement>('[data-cl-focus="account"]');
    if (!panel || !toggle) return;

    const supportsPopover =
      typeof panel.showPopover === "function" && typeof panel.hidePopover === "function";
    if (supportsPopover && !panel.hasAttribute("popover")) {
      panel.setAttribute("popover", "manual");
    }

    if (!this.#accountOpen) {
      if (supportsPopover) {
        try {
          panel.hidePopover();
        } catch {
          // Ignore if already closed or unsupported in simulated DOM.
        }
      }
      panel.style.left = "";
      panel.style.top = "";
      return;
    }

    if (supportsPopover) {
      try {
        panel.showPopover();
      } catch {
        // Ignore if unsupported in simulated DOM.
      }
    }

    const place = async () => {
      if (!this.#accountOpen || this.#destroyed || !toggle.isConnected || !panel.isConnected)
        return;
      const rect = panel.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;
      try {
        const { x, y } = await computePosition(toggle, panel, {
          strategy: "fixed",
          placement: "bottom-end",
          middleware: [offset(6), flip(), shift({ padding: 8 })],
        });
        if (!this.#accountOpen || this.#destroyed) return;
        Object.assign(panel.style, {
          left: `${Math.round(x)}px`,
          top: `${Math.round(y)}px`,
          right: "auto",
          bottom: "auto",
          margin: "0",
        });
      } catch {
        // Fallback to CSS anchor / relative positioning.
      }
    };

    let raf = 0;
    let positioned = false;
    const schedule = () => {
      if (!positioned || typeof requestAnimationFrame !== "function") {
        positioned = true;
        void place();
        return;
      }
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        void place();
      });
    };
    const stopAuto = autoUpdate(toggle, panel, schedule);
    this.#stopAccountFloat = () => {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      stopAuto();
    };
  }

  #syncCommentMenuFloat() {
    this.#stopCommentMenuFloat?.();
    this.#stopCommentMenuFloat = undefined;

    for (const openPanel of this.#content.querySelectorAll<HTMLElement>(
      '[data-cl-part="comment-more-actions"][popover]',
    )) {
      if (this.#commentMenuId && openPanel.id === this.#commentMenuDomId(this.#commentMenuId))
        continue;
      if (typeof openPanel.hidePopover === "function") {
        try {
          openPanel.hidePopover();
        } catch {
          // Ignore if already closed or unsupported in simulated DOM.
        }
      }
      openPanel.style.left = "";
      openPanel.style.top = "";
    }

    if (!this.#commentMenuId) return;

    const panel = this.#content.querySelector<HTMLElement>(
      `#${CSS.escape(this.#commentMenuDomId(this.#commentMenuId))}`,
    );
    const toggle = this.#content.querySelector<HTMLElement>(
      `[data-cl-focus="${CSS.escape(`more-button:${this.#commentMenuId}`)}"]`,
    );
    if (!panel || !toggle) {
      this.#commentMenuId = undefined;
      return;
    }

    const supportsPopover =
      typeof panel.showPopover === "function" && typeof panel.hidePopover === "function";
    if (supportsPopover && !panel.hasAttribute("popover")) {
      panel.setAttribute("popover", "manual");
    }

    const supportsImplicitAnchor =
      supportsPopover &&
      typeof CSS !== "undefined" &&
      typeof ToggleEvent !== "undefined" &&
      "source" in ToggleEvent.prototype &&
      CSS.supports("position-area: block-end") &&
      CSS.supports("position-try-fallbacks: flip-block");

    if (supportsPopover) {
      try {
        if (supportsImplicitAnchor) {
          (panel.showPopover as (options?: { source?: HTMLElement }) => void)({ source: toggle });
        } else {
          panel.showPopover();
        }
      } catch {
        // Ignore if unsupported in simulated DOM.
      }
    }

    if (supportsImplicitAnchor) {
      panel.style.left = "";
      panel.style.top = "";
      panel.style.right = "";
      panel.style.bottom = "";
      panel.style.margin = "";
      return;
    }

    const place = async () => {
      if (!this.#commentMenuId || this.#destroyed || !toggle.isConnected || !panel.isConnected)
        return;
      const rect = panel.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;
      try {
        const { x, y } = await computePosition(toggle, panel, {
          strategy: "fixed",
          placement: "bottom-start",
          middleware: [offset(6), flip(), shift({ padding: 8 })],
        });
        if (!this.#commentMenuId || this.#destroyed) return;
        Object.assign(panel.style, {
          left: `${Math.round(x)}px`,
          top: `${Math.round(y)}px`,
          right: "auto",
          bottom: "auto",
          margin: "0",
        });
      } catch {
        // Fallback to relative placement.
      }
    };

    let raf = 0;
    let positioned = false;
    const schedule = () => {
      if (!positioned || typeof requestAnimationFrame !== "function") {
        positioned = true;
        void place();
        return;
      }
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        void place();
      });
    };
    const stopAuto = autoUpdate(toggle, panel, schedule);
    this.#stopCommentMenuFloat = () => {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      stopAuto();
    };
  }

  #render() {
    if (this.#destroyed) return;
    try {
      this.#renderBody();
      this.#syncMentionMenus();
      syncLocaleAttributes(this.#root, this.#options.locale);
      syncClassNames(this.#root, this.#options.classNames);
    } catch (error) {
      renderWidgetCrashFallback(this.#root, error, this.#options.onError);
    }
  }

  #syncMentionMenus() {
    const search = this.#options.mentions?.search;
    const active = new Set<HTMLTextAreaElement>();
    if (search && typeof this.#root.querySelectorAll === "function") {
      const inputs = this.#root.querySelectorAll<HTMLTextAreaElement>(
        'textarea[data-cl-part="comments-input"]',
      );
      for (const textarea of inputs) {
        const focusKey = textarea.dataset.clFocus;
        if (!focusKey || focusKey.startsWith("report:")) continue;
        active.add(textarea);
        if (!this.#mentionMenus.has(textarea)) {
          const draftKey = (focusKey === "composer" ? "root" : focusKey) as DraftKey;
          this.#mentionMenus.set(
            textarea,
            bindMentionMenu(textarea, search, (nextValue) => {
              this.#drafts.set(draftKey, nextValue);
            }),
          );
        }
      }
    }
    for (const [textarea, menu] of this.#mentionMenus) {
      if (!active.has(textarea)) {
        menu.destroy();
        this.#mentionMenus.delete(textarea);
      }
    }
  }

  #renderBody() {
    const active = this.#root.ownerDocument.activeElement as HTMLElement | null;
    const focusKey =
      this.#focusAfterRender ??
      (active && this.#content.contains(active) ? active.dataset.clFocus : undefined);
    const selection =
      active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement
        ? [active.selectionStart, active.selectionEnd]
        : undefined;
    this.#focusAfterRender = undefined;

    this.#snapshot = undefined;
    this.#root.dataset.clState = this.#state;
    this.#root.setAttribute("aria-busy", String(this.#state === "loading"));
    if (this.#layout) this.#layout.render();
    else {
      const reserved = this.#state === "loading" && !this.#shown ? this.#reserved : undefined;
      if (reserved) {
        this.#content.dataset.clReserved = "";
        this.#content.style.setProperty("--calmlens-comments-reserved", `${reserved}px`);
      } else {
        delete this.#content.dataset.clReserved;
        this.#content.style.removeProperty("--calmlens-comments-reserved");
      }
      render(this.#template(), this.#content);
    }
    this.#syncSort();

    if (this.#session) this.#syncAccountFloat();
    else {
      this.#stopAccountFloat?.();
      this.#stopAccountFloat = undefined;
    }
    this.#syncCommentMenuFloat();

    // What was added is only in the app's layout once the app has drawn it.
    if (focusKey && !this.#focusOn(focusKey, selection) && this.#layout)
      onceDrawn(this.#layout, () => this.#focusOn(focusKey));

    if (this.#signIn.step === "email") {
      this.#humanCheck ??= renderHumanCheck({
        cdnBaseUrl: this.#options.cdnBaseUrl,
        theme: this.#root.dataset.clScheme === "dark" ? "dark" : "light",
        title: this.#messages.humanCheck,
        onInteractive: () => {
          if (this.#signInCheckInteractive || this.#destroyed) return;
          this.#signInCheckInteractive = true;
          this.#render();
          this.#announce(this.#messages.signInHumanCheckPrompt);
        },
      });
      if (!this.#humanCheckSlot.contains(this.#humanCheck.frame)) {
        this.#humanCheckSlot.replaceChildren(this.#humanCheck.frame);
      }
    }
  }

  /** Moves to the element with a `data-cl-focus` key, and says whether there is one. */
  #focusOn(key: string, selection?: readonly (number | null)[]): boolean {
    if (this.#destroyed) return true;
    const target = this.#content.querySelector<HTMLElement>(`[data-cl-focus="${CSS.escape(key)}"]`);
    if (!target) return false;
    if (target === this.#root.ownerDocument.activeElement) return true;
    target.focus({ preventScroll: !this.#isFocusMove(key) });
    if (
      selection &&
      (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) &&
      selection[0] !== null
    ) {
      try {
        target.setSelectionRange(selection[0] ?? null, selection[1] ?? selection[0] ?? null);
      } catch {
        // Inputs such as email don't have a selection.
      }
    }
    return true;
  }

  /** Whether there's a thread to show, and not that it's loading or couldn't. */
  get #shown(): boolean {
    return (
      this.#state === "loaded" ||
      (this.#state === "loading" && (this.#comments.length > 0 || this.#showingPage))
    );
  }

  get #canComment(): boolean {
    return Boolean(this.#session) && !this.#restriction && this.#thread?.status !== "closed";
  }

  /** Shows the order in its control, which keeps the reader's choice through a render. */
  #syncSort() {
    for (const select of this.#content.querySelectorAll<HTMLSelectElement>(
      partSelector("comments-select"),
    ))
      if (select.value !== this.#sort) select.value = this.#sort;
  }

  /** The order's control. The app's layout has no label beside it, so it needs a name. */
  #sortTemplate(label?: string): TemplateResult {
    const m = this.#messages;
    // In the widget's own layout, `#syncSort` chooses it after every render.
    const marked = this.#composed || ServerRoot.is(this.#root);
    const names = { newest: m.sortNewest, oldest: m.sortOldest, top: m.sortTop };
    return html`<select
      data-cl-part="comments-select"
      data-cl-focus="sort"
      aria-label=${label ?? nothing}
      @change=${(event: Event) =>
        void this.#changeSort((event.currentTarget as HTMLSelectElement).value as DiscussionSort)}
    >${SORTS.map(
      (value, index) =>
        html`<option value=${value} ?selected=${marked && value === this.#sort}>${names[value]}${this.#sortTicks[index] ?? iconTemplate("check", this.#options.icons, "comments-select-check")}</option>`,
    )}</select>`;
  }

  #titleTemplate(): TemplateResult {
    return renderHeading(this.#options.headingLevel ?? 2, this.#ids.heading, this.#headingText());
  }

  #template(): TemplateResult {
    const account = this.#shown ? this.#accountTemplate() : nothing;
    const signIn = this.#shown ? this.#signInButtonTemplate() : nothing;
    return html`
      <div data-cl-part="comments-header">
        ${this.#titleTemplate()}
        <div data-cl-part="comments-header-controls">
          ${
            this.#shown && this.#comments.length
              ? html`<label data-cl-part="comments-sort"><span>${this.#messages.sort}</span>${this.#sortTemplate()}</label>`
              : nothing
          }
          <div data-cl-part="comments-header-account">
            ${account}
            ${signIn === nothing ? nothing : html`<div data-cl-part="comments-account">${signIn}</div>`}
          </div>
        </div>
      </div>
      <div data-cl-part="comments-body">
        ${this.#shown ? this.#bodyTemplate() : this.#statusTemplate()}
      </div>
    `;
  }

  /** That the thread is loading, couldn't load, or is turned off. */
  #statusTemplate(): TemplateResult | typeof nothing {
    const m = this.#messages;
    if (this.#shown) return nothing;
    if (this.#state === "disabled") {
      return html`<p data-cl-part="comments-notice">${m.disabled}</p>`;
    }
    return this.#state === "error"
      ? noticeTemplate({
          part: "comments-notice",
          tone: "error",
          message: m.loadFailed,
          action: { label: m.retry, focusKey: "retry", onClick: () => void this.#reload() },
        })
      : noticeTemplate({
          part: "comments-loading",
          tone: "loading",
          message: m.loading,
          icons: this.#options.icons,
        });
  }

  /** Why the reader can't comment, when signing in wouldn't help. */
  #noticeTemplate(): TemplateResult | typeof nothing {
    const m = this.#messages;
    const text =
      this.#thread?.status === "closed"
        ? m.closed
        : this.#session && this.#restriction
          ? this.#restriction.until === null
            ? m["author/restricted"]
            : formatCommentsMessage(m.restrictedUntil, {
                until: formatAbsoluteTime(new Date(this.#restriction.until), this.#lang()),
              })
          : undefined;
    return text ? html`<p data-cl-part="comments-notice">${text}</p>` : nothing;
  }

  #signInPromptTemplate(): TemplateResult | typeof nothing {
    return this.#session || this.#signIn.step !== "idle" || this.#thread?.status === "closed"
      ? nothing
      : html`<p data-cl-part="comments-empty">${this.#messages.signInPrompt}</p>`;
  }

  #emptyTemplate(): TemplateResult {
    return noticeTemplate({
      part: "comments-empty",
      tone: "empty",
      message: this.#messages.empty,
    });
  }

  #loadMoreTemplate(): TemplateResult | typeof nothing {
    return this.#nextCursor
      ? buttonTemplate({
          label: this.#messages.loadMore,
          busy: this.#busy.has("more"),
          disabled: this.#busy.has("more"),
          focusKey: "more",
          icons: this.#options.icons,
          onClick: () => void this.loadMore(),
        })
      : nothing;
  }

  #bodyTemplate(): TemplateResult {
    const signedOut = !this.#session && this.#signIn.step === "idle";
    const open = this.#thread?.status !== "closed";
    return html`
      ${this.#signInFormTemplate()}
      ${signedOut && open ? this.#errorTemplate("sign-in") : nothing}
      ${!this.#canSignIn || !this.#comments.length ? this.#signInPromptTemplate() : nothing}
      ${this.#noticeTemplate()}
      ${this.#canComment ? this.#composerTemplate("root") : nothing}
      ${
        this.#comments.length
          ? this.#listTemplate(this.#comments, 0)
          : this.#canComment
            ? this.#emptyTemplate()
            : nothing
      }
      ${
        this.#nextCursor
          ? html`
            <div data-cl-part="comments-more">
              ${this.#loadMoreTemplate()}
              ${this.#errorTemplate("more")}
            </div>
          `
          : nothing
      }
      ${this.#brandingTemplate()}
    `;
  }

  /** One part of the widget, for a layout of the app's own. */
  piece(name: string, key?: unknown): TemplateResult | typeof nothing {
    if (name === "title") return this.#titleTemplate();
    if (name === "status") return this.#statusTemplate();
    if (!this.#shown) return nothing;
    const id = (key as WidgetPost | undefined)?.id;
    if (id !== undefined) {
      const comment = this.#find(id);
      return comment ? this.#commentPart(name, comment) : nothing;
    }
    switch (name) {
      case "sort":
        return this.#comments.length ? this.#sortTemplate(this.#messages.sort) : nothing;
      case "sign-in":
        return this.#signInButtonTemplate();
      case "sign-in-form":
        return this.#signInFormTemplate();
      case "account":
        return this.#accountTemplate();
      case "notice": {
        const notice = this.#noticeTemplate();
        return notice === nothing ? this.#signInPromptTemplate() : notice;
      }
      case "composer":
        return this.#canComment ? this.#composerTemplate("root") : nothing;
      case "list":
        return this.#comments.length ? this.#listTemplate(this.#comments, 0) : nothing;
      case "empty":
        return this.#comments.length ? nothing : this.#emptyTemplate();
      case "load-more":
        return this.#loadMoreTemplate();
      case "error": {
        // The form shows its own.
        const signIn = this.#signIn.step === "idle" ? this.#errorTemplate("sign-in") : nothing;
        return signIn === nothing ? this.#errorTemplate("more") : signIn;
      }
      case "branding":
        return this.#brandingTemplate();
      default:
        return nothing;
    }
  }

  /** One part of a comment. */
  #commentPart(name: string, comment: WidgetPost): TemplateResult | typeof nothing {
    switch (name) {
      case "item":
        return this.#itemTemplate(comment);
      case "comment":
        return this.#commentTemplate(comment);
      case "avatar":
        return this.#authorAvatarTemplate(comment);
      case "author":
        return this.#authorTemplate(comment);
      case "time":
        return this.#timeTemplate(comment);
      case "body":
        return this.#bodyTextTemplate(comment);
      case "attachments":
        return this.#attachmentsTemplate(comment);
      case "note":
        return this.#noteTemplate(comment);
      case "error": {
        const error = this.#errorTemplate(`comment:${comment.id}`);
        return error === nothing ? this.#errorTemplate(`replies:${comment.id}`) : error;
      }
      case "edit-form":
        return this.#isEditing(comment) ? this.#editTemplate(comment) : nothing;
      case "report-form":
        return this.#reporting === comment.id ? this.#reportTemplate(comment) : nothing;
      case "reply-form":
        return this.#replyFormTemplate(comment);
      case "replies":
        return this.#repliesTemplate(comment);
      case "load-replies":
        return this.#loadRepliesTemplate(comment);
    }
    if (comment.body === null || this.#isEditing(comment)) return nothing;
    switch (name) {
      case "like":
        return this.#likeButtonTemplate(comment);
      case "reply":
        return this.#replyButtonTemplate(comment);
      case "edit":
        return this.#editButtonTemplate(comment);
      case "delete":
        return this.#deleteButtonTemplate(comment);
      case "confirm-delete":
        return this.#confirmDeleteTemplate(comment);
      case "report":
        return this.#reportButtonTemplate(comment);
      default:
        return nothing;
    }
  }

  #isFocusMove(key: string) {
    return key.startsWith("comment:") || key.startsWith("error:") || key === "heading";
  }

  #submitButtonTemplate(label: string, busy: boolean): TemplateResult {
    return buttonTemplate({
      label,
      variant: "primary",
      type: "submit",
      busy,
      disabled: busy,
      icons: this.#options.icons,
    });
  }

  /** The signed-in reader's account: a button, and the menu it opens. */
  #accountTemplate(): TemplateResult | typeof nothing {
    const m = this.#messages;
    const author = this.#session?.author;
    // A server only knows the name its token gives
    if (!author || (!author.name && ServerRoot.is(this.#root))) return nothing;
    const confirming = this.#confirmingAccountDelete;
    const busy = this.#busy.has("account");
    const open = this.#accountOpen;
    const signedInLabel = formatCommentsMessage(m.signedInAs, { name: author.name });
    return html`
          <div data-cl-part="comments-account">
            <div data-cl-part="comments-account-menu">
              <button
                type="button"
                data-cl-part="comments-account-toggle"
                aria-expanded=${open ? "true" : "false"}
                aria-controls=${open ? this.#ids.accountMenu : nothing}
                aria-label=${m.account}
                aria-description=${signedInLabel}
                title=${signedInLabel}
                data-cl-focus="account"
                @click=${() => {
                  if (this.#accountOpen) this.#closeAccountMenu(true);
                  else {
                    this.#commentMenuId = undefined;
                    this.#accountOpen = true;
                    this.#render();
                  }
                }}
              >
                ${this.#avatarTemplate({ name: author.name, avatarUrl: author.avatar?.url ?? null })}
                <span data-cl-part="comments-signed-in" aria-hidden="true">${author.name}</span>
                <span data-cl-part="sr">${signedInLabel}</span>
                <span data-cl-part="sr">${m.account}</span>
              </button>
              ${
                open
                  ? html`<div data-cl-part="comments-account-actions" id=${this.#ids.accountMenu}>
                      ${this.#avatarSettingsTemplate(author)}
                      ${
                        author.email
                          ? html`<label data-cl-part="comments-account-option">
                              <span>${m.replyEmails}</span>
                              <input
                                type="checkbox"
                                role="switch"
                                data-cl-focus="reply-emails"
                                .checked=${live(author.replyEmails)}
                                ?disabled=${busy}
                                @change=${(event: Event) => {
                                  void this.#setReplyEmails(
                                    (event.currentTarget as HTMLInputElement).checked,
                                  );
                                }}
                              />
                            </label>`
                          : nothing
                      }
                      ${
                        this.#thread?.settings.avatarUploaderId || author.email
                          ? html`<hr data-cl-part="comments-separator" />`
                          : nothing
                      }
                      <button
                        type="button"
                        data-cl-button="bare"
                        data-cl-part="comments-action"
                        data-cl-focus="download"
                        ?disabled=${busy}
                        @click=${() => void this.#downloadData()}
                      >${m.downloadData}</button>
                      ${
                        confirming
                          ? html`
                            <div data-cl-part="comments-confirm" role="group" aria-label=${m.deleteAccount}>
                              <p>${
                                isSsoSession(this.#session)
                                  ? m.deleteAccountConfirmSso
                                  : m.deleteAccountConfirm
                              }</p>
                              <button
                                type="button"
                                data-cl-button="bare"
                                data-cl-part="comments-action"
                                data-cl-tone="danger"
                                data-cl-focus="delete-account-confirm"
                                ?disabled=${busy}
                                @click=${() => void this.#deleteAccount()}
                              >${m.deleteAccount}</button>
                              <button
                                type="button"
                                data-cl-button="bare"
                                data-cl-part="comments-action"
                                @click=${() => {
                                  this.#confirmingAccountDelete = false;
                                  this.#focusAfterRender = "delete-account";
                                  this.#render();
                                }}
                              >${m.cancel}</button>
                            </div>
                          `
                          : html`
                            <button
                              type="button"
                              data-cl-button="bare"
                              data-cl-part="comments-action"
                              data-cl-tone="danger"
                              data-cl-focus="delete-account"
                              @click=${() => {
                                this.#confirmingAccountDelete = true;
                                this.#focusAfterRender = "delete-account-confirm";
                                this.#render();
                              }}
                            >${m.deleteAccount}</button>
                          `
                      }
                      <button
                        type="button"
                        data-cl-button="bare"
                        data-cl-part="comments-action"
                        data-cl-focus="sign-out"
                        @click=${() => this.signOut()}
                      >${m.signOut}</button>
                      ${this.#errorTemplate("account")}
                    </div>`
                  : nothing
              }
            </div>
          </div>
    `;
  }

  get #canSignIn(): boolean {
    const { signIn } = this.#thread?.settings ?? { signIn: { sso: true, email: true } };
    const { getToken, tokenUrl, onSignInRequest } = this.#options;
    return signIn.email || (signIn.sso && Boolean(getToken || tokenUrl || onSignInRequest));
  }

  #signInButtonTemplate(): TemplateResult | typeof nothing {
    if (
      this.#session ||
      this.#signIn.step !== "idle" ||
      this.#thread?.status === "closed" ||
      !this.#canSignIn
    )
      return nothing;
    return html`<button
      type="button"
      data-cl-button="primary"
      data-cl-focus="sign-in"
      @click=${() => void this.#requestSignIn()}
    >${this.#messages.signIn}</button>`;
  }

  /** Signs in by email: asks for the address, then the code sent to it. */
  #signInFormTemplate(): TemplateResult | typeof nothing {
    if (this.#session || this.#signIn.step === "idle") return nothing;
    const m = this.#messages;
    const busy = this.#busy.has("sign-in");
    const signInErrorId = this.#errorId("sign-in");
    if (this.#signIn.step === "email") {
      const emailInvalid = this.#invalidField === "email" && this.#errors.has("sign-in");
      return html`
        <form
            data-cl-part="comments-sign-in"
            novalidate
            @submit=${(event: SubmitEvent) => {
              event.preventDefault();
              void this.#sendCode(this.#emailInput);
            }}
          >
            <label data-cl-part="comments-field">
              <span>${m.emailLabel}</span>
              <input
                type="email"
                name="email"
                autocomplete="email"
                required
                maxlength="320"
                data-cl-focus="email"
                aria-invalid=${emailInvalid ? "true" : nothing}
                aria-describedby=${emailInvalid ? signInErrorId : nothing}
                .value=${live(this.#emailInput)}
                @input=${(event: InputEvent) => {
                  this.#emailInput = (event.currentTarget as HTMLInputElement).value;
                  if (this.#invalidField === "email") {
                    this.#invalidField = undefined;
                    this.#errors.delete("sign-in");
                    this.#render();
                  }
                }}
              />
            </label>
            ${
              this.#signInCheckInteractive || this.#signInCheckingHuman
                ? html`<div data-cl-part="comments-human-check-prompt">
                    <p>${m.signInHumanCheckPrompt}</p>
                  </div>`
                : nothing
            }
            ${this.#humanCheckSlot}
            <div data-cl-part="comments-buttons">
              ${this.#submitButtonTemplate(m.sendCode, busy)}
              <button
                type="button"
                data-cl-button="outline"
                @click=${() => this.#enterExistingCode(this.#emailInput)}
              >${m.haveCode}</button>
              <button
                type="button"
                data-cl-button="outline"
                @click=${() => this.#cancelSignIn()}
              >${m.cancel}</button>
            </div>
            ${this.#errorTemplate("sign-in")}
        </form>
      `;
    }

    const { email, sent } = this.#signIn;
    const codeInvalid = this.#invalidField === "code" && this.#errors.has("sign-in");
    return html`
      <form
            data-cl-part="comments-sign-in"
            novalidate
            @submit=${(event: SubmitEvent) => {
              event.preventDefault();
              void this.#verifyCode(email, this.#codeInput, this.#displayNameInput);
            }}
          >
            <p>${formatCommentsMessage(sent ? m.codeSent : m.codePrompt, { email })}</p>
            <label data-cl-part="comments-field">
              <span>${m.codeLabel}</span>
              <input
                type="text"
                name="code"
                inputmode="numeric"
                autocomplete="one-time-code"
                pattern="\\d{6}"
                maxlength="6"
                required
                data-cl-focus="code"
                aria-invalid=${codeInvalid ? "true" : nothing}
                aria-describedby=${codeInvalid ? signInErrorId : nothing}
                .value=${live(this.#codeInput)}
                @input=${(event: InputEvent) => {
                  this.#codeInput = (event.currentTarget as HTMLInputElement).value;
                  if (this.#invalidField === "code") {
                    this.#invalidField = undefined;
                    this.#errors.delete("sign-in");
                    this.#render();
                  }
                }}
              />
            </label>
            <label data-cl-part="comments-field">
              <span>${m.nameLabel}</span>
              <input
                type="text"
                name="name"
                autocomplete="nickname"
                maxlength=${AUTHOR_NAME_MAX_LENGTH}
                .value=${live(this.#displayNameInput)}
                @input=${(event: InputEvent) => {
                  this.#displayNameInput = (event.currentTarget as HTMLInputElement).value;
                }}
              />
            </label>
            <div data-cl-part="comments-buttons">
              ${this.#submitButtonTemplate(m.verify, busy)}
              <button
                type="button"
                data-cl-button="outline"
                @click=${() => this.#cancelSignIn()}
              >${m.cancel}</button>
            </div>
            ${this.#errorTemplate("sign-in")}
      </form>
    `;
  }

  #brandingTemplate(): TemplateResult | typeof nothing {
    if (!this.#thread?.settings.branding) return nothing;
    const { poweredBy } = this.#messages;
    const index = poweredBy.indexOf("CalmLens");
    if (index === -1) {
      return html`<p data-cl-part="comments-branding"><a href=${COMMENTS_BRANDING_URL} target="_blank" rel="noopener">${poweredBy}</a></p>`;
    }
    const before = poweredBy.slice(0, index).trimEnd();
    const after = poweredBy.slice(index + "CalmLens".length).trimStart();
    return html`<p data-cl-part="comments-branding"><a
      href=${COMMENTS_BRANDING_URL}
      target="_blank"
      rel="noopener"
      aria-label=${poweredBy}
    >${before ? html`<span aria-hidden="true">${before}</span>` : nothing}${
      this.#brandLogo
    }${after ? html`<span aria-hidden="true">${after}</span>` : nothing}</a></p>`;
  }

  #cancelSignIn() {
    this.#signInAttempt += 1;
    this.#signIn = { step: "idle" };
    this.#emailInput = "";
    this.#codeInput = "";
    this.#displayNameInput = "";
    this.#invalidField = undefined;
    this.#humanCheck?.remove();
    this.#humanCheck = undefined;
    this.#humanCheckSlot.replaceChildren();
    this.#signInCheckInteractive = false;
    this.#signInCheckingHuman = false;
    this.#busy.delete("sign-in");
    this.#errors.delete("sign-in");
    this.#focusAfterRender = "sign-in";
    this.#render();
  }

  /** Someone's picture, unless it isn't safe to show or didn't load. */
  #avatarUrl(url: string | null): string | undefined {
    return url && !this.#brokenAvatars.has(url) && isSafeMediaUrl(url) ? url : undefined;
  }

  #avatarTemplate(author: { name: string; avatarUrl: string | null }): TemplateResult {
    const url = this.#avatarUrl(author.avatarUrl);
    return avatarTemplate({
      part: "comments-avatar",
      name: author.name,
      url,
      onError: () => {
        if (url) this.#brokenAvatars.add(url);
        this.#render();
      },
    });
  }

  #errorTemplate(key: string): TemplateResult | typeof nothing {
    return errorTemplate({
      part: "comments-error",
      message: this.#errors.get(key),
      id: this.#errorId(key),
      focusKey: `error:${key}`,
    });
  }

  #composerTemplate(key: DraftKey, parent?: WidgetPost): TemplateResult {
    const m = this.#messages;
    const busy = this.#busy.has(key);
    const label = parent
      ? formatCommentsMessage(m.replyTo, { name: parent.author.name })
      : m.composerLabel;
    const attachmentsEnabled = Boolean(
      this.#thread?.settings.attachmentUploaderId && this.#session,
    );
    const items = this.#attachments.get(key)?.items ?? [];

    return composerTemplate(
      {
        value: this.#drafts.get(key) ?? "",
        label,
        placeholder: parent ? m.replyPlaceholder : m.composerPlaceholder,
        rows: parent ? 2 : 3,
        maxLength: POST_BODY_MAX_LENGTH,
        required: true,
        busy,
        submitLabel: m.post,
        submittingLabel: m.posting,
        cancelLabel: parent ? m.cancel : undefined,
        error: this.#errors.get(key),
        errorId: this.#errorId(key),
        icons: this.#options.icons,
        inputFocusKey: key === "root" ? "composer" : key,
        errorFocusKey: `error:${key}`,
        attachments: attachmentsEnabled
          ? {
              enabled: true,
              items: items.map((item) => ({
                key: item.key,
                file: item.file,
                stage: item.stage,
                previewUrl: item.previewUrl,
                busy: isUploadItemBusy(item),
                canRetry: item.stage === "failed" && Boolean(item.canRetryCheck),
                error:
                  item.stage === "failed"
                    ? commentsErrorMessage(m, item.errorCode ?? "failed")
                    : undefined,
              })),
              canAdd: items.length < (this.#attachments.get(key)?.limit ?? POST_ATTACHMENTS_MAX),
              busy: this.#busy.has(`attach:${key}`),
              accept: "image/*,video/*",
              multiple: true,
              attachLabel: m.attach,
              uploadingLabel: m.attachmentUploading,
              removeLabel: (name) => formatCommentsMessage(m.attachmentRemove, { name }),
              retryLabel: (name) => formatCommentsMessage(m.attachmentRetry, { name }),
              focusKey: `attach:${key}`,
              onAddFiles: (files) => {
                void this.#attach(key, files);
              },
              onRemove: (itemKey) => {
                const bundle = this.#attachments.get(key);
                bundle?.controller.remove(itemKey);
                if (bundle && !bundle.items.length) this.#dropAttachments(key);
                this.#focusAfterRender = `attach:${key}`;
                this.#render();
              },
              onRetry: (itemKey) => {
                this.#attachments.get(key)?.controller.retry(itemKey);
              },
              onDirectoryDropped: () => {
                this.#errors.set(key, m.fileDirectory);
                this.#render();
              },
            }
          : undefined,
        onInput: (nextValue) => {
          this.#drafts.set(key, nextValue);
          if (this.#errors.get(key) === m.commentEmpty && nextValue.trim()) {
            this.#errors.delete(key);
            this.#render();
          }
          this.#prepareHumanCheck(key);
        },
        onSubmit: () => {
          void this.#post(key, parent);
        },
        onCancel: parent ? () => this.#closeForms(parent) : undefined,
        onPasteFiles: attachmentsEnabled
          ? (files) => {
              void this.#attach(key, files);
            }
          : undefined,
      },
      (this.#postCheckShown && this.#postCheckKey === key) || this.#postWaitingHuman === key
        ? html`
            <div data-cl-part="comments-human-check-prompt">
              <div data-cl-part="comments-human-check-row">
                <p>${
                  this.#postCheckShown && this.#postCheckKey === key
                    ? m.humanCheckPrompt
                    : m.humanCheckWaiting
                }</p>
                <button
                  type="button"
                  data-cl-button="outline"
                  @click=${() => this.#cancelPostHumanCheck()}
                >${m.cancel}</button>
              </div>
              ${
                this.#postCheckShown && this.#postCheckKey === key
                  ? html`<div data-cl-part="comments-human-check-space" aria-hidden="true"></div>`
                  : nothing
              }
            </div>
          `
        : undefined,
    );
  }

  #closeForms(comment: WidgetPost) {
    const action =
      this.#replyingTo === comment.id
        ? `reply-button:${comment.id}`
        : this.#editing === comment.id
          ? `edit-button:${comment.id}`
          : `${this.#composed ? "report" : "more"}-button:${comment.id}`;
    this.#replyingTo = this.#editing = this.#reporting = undefined;
    this.#focusAfterRender = action;
    this.#render();
  }

  #listTemplate(comments: WidgetPost[], depth: number): TemplateResult {
    return html`
      <ol data-cl-part="comments-list" data-cl-depth=${depth}>
        ${repeat(
          comments,
          (comment) => comment.id,
          (comment) => this.#itemTemplate(comment),
        )}
      </ol>
    `;
  }

  #repliesTemplate(comment: WidgetPost): TemplateResult | typeof nothing {
    return comment.replies?.length
      ? this.#listTemplate(comment.replies, comment.depth + 1)
      : nothing;
  }

  #itemTemplate(comment: WidgetPost): TemplateResult {
    const loadReplies = this.#loadRepliesTemplate(comment);
    return html`
      <li data-cl-part="comments-item">
        ${this.#commentTemplate(comment)}
        ${this.#repliesTemplate(comment)}
        ${
          loadReplies === nothing
            ? nothing
            : html`
              <div data-cl-part="comments-more-replies">
                ${loadReplies}
                ${this.#errorTemplate(`replies:${comment.id}`)}
              </div>
            `
        }
      </li>
    `;
  }

  #loadRepliesTemplate(comment: WidgetPost): TemplateResult | typeof nothing {
    const cursor = this.#replyCursors.get(comment.id);
    const remaining = comment.replyCount - (comment.replies ?? []).filter(isVisible).length;
    if (!cursor && (cursor === null || remaining <= 0)) return nothing;
    const key = `replies:${comment.id}`;
    const { icons } = this.#options;
    return html`<button
      type="button"
      data-cl-button="bare"
      data-cl-part="comments-action"
      data-cl-focus=${key}
      ?disabled=${this.#busy.has(key)}
      @click=${() => void this.#loadReplies(comment)}
    >${this.#busy.has(key) ? spinnerTemplate(icons) : iconTemplate("expand", icons)}${formatPluralCount(
      remaining,
      this.#messages,
      { singular: "moreRepliesOne", plural: "moreReplies" },
      this.#lang(),
    )}</button>`;
  }

  #isEditing(comment: WidgetPost): boolean {
    return this.#editing === comment.id && comment.own && !this.#restriction;
  }

  #commentTemplate(comment: WidgetPost): TemplateResult {
    const m = this.#messages;
    const placeholder = comment.body === null;
    const editing = this.#isEditing(comment);
    return html`
      <article
        data-cl-part="comment"
        aria-labelledby=${this.#authorNameId(comment)}
        data-cl-status=${comment.status}
        data-cl-own=${comment.own}
        data-cl-featured=${comment.featured}
        tabindex="-1"
        data-cl-focus=${`comment:${comment.id}`}
        data-cl-comment-id=${comment.id}
      >
        <header data-cl-part="comment-header">
          ${this.#authorAvatarTemplate(comment)}
          ${this.#authorTemplate(comment)}
          ${this.#timeTemplate(comment)}
          ${
            comment.editedAt !== null && !placeholder
              ? html`<span data-cl-part="comment-edited">${m.edited}</span>`
              : nothing
          }
          ${
            comment.featured
              ? html`<span data-cl-part="comment-badge">${m.featured}</span>`
              : nothing
          }
          ${
            comment.own && comment.status === "limited"
              ? html`<span data-cl-part="comment-badge" data-cl-tone="warning" title=${m.limitedNote}>${m.limited}</span>`
              : nothing
          }
        </header>
        ${editing ? this.#editTemplate(comment) : nothing}
        ${this.#bodyTextTemplate(comment)}
        ${this.#attachmentsTemplate(comment)}
        ${this.#pendingNoteTemplate(comment)}
        ${this.#maskedNoteTemplate(comment)}
        ${
          placeholder || editing
            ? nothing
            : html`
              <div data-cl-part="comment-actions">
                ${this.#likeButtonTemplate(comment)}
                ${this.#replyButtonTemplate(comment)}
                ${this.#editButtonTemplate(comment)}
                ${this.#confirmDeleteTemplate(comment)}
                ${this.#deleteButtonTemplate(comment)}
                ${this.#moreMenuTemplate(comment)}
              </div>
              ${this.#errorTemplate(`comment:${comment.id}`)}
            `
        }
        ${this.#reporting === comment.id ? this.#reportTemplate(comment) : nothing}
        ${this.#replyFormTemplate(comment)}
      </article>
    `;
  }

  #authorNameId(comment: WidgetPost): string {
    return `${this.#ids.heading}-author-${comment.id}`;
  }

  #authorAvatarTemplate(comment: WidgetPost): TemplateResult | typeof nothing {
    return comment.body === null ? nothing : this.#avatarTemplate(comment.author);
  }

  /** Who wrote it, or that it's gone. */
  #authorTemplate(comment: WidgetPost): TemplateResult {
    const m = this.#messages;
    return html`<span data-cl-part="comment-author" id=${this.#authorNameId(comment)}>${
      comment.body === null
        ? comment.status === "deleted"
          ? m.deletedPlaceholder
          : m.removedPlaceholder
        : comment.author.name
    }</span>`;
  }

  #timeTemplate(comment: WidgetPost): TemplateResult | typeof nothing {
    if (comment.body === null || comment.createdAt === undefined) return nothing;
    const time = new Date(comment.createdAt);
    const lang = this.#lang();
    const timeZone = ServerRoot.is(this.#root) ? SERVER_TIME_ZONE : undefined;
    // React compares what it's sent with what it draws, and how long ago it was changes on the way.
    const text =
      timeZone && this.#composed
        ? formatAbsoluteTime(time, lang, timeZone)
        : formatCommentTime(time, lang, timeZone);
    return html`<time data-cl-part="comment-time" datetime=${time.toISOString()}>${text}</time>`;
  }

  #bodyTextTemplate(comment: WidgetPost): TemplateResult | typeof nothing {
    if (comment.body === null || this.#isEditing(comment)) return nothing;
    if (this.#options.markdown === false && !this.#options.mentions) {
      return html`<p data-cl-part="comment-body" dir="auto">${comment.body}</p>`;
    }
    return renderRichText(comment.body, {
      markdown: this.#options.markdown !== false,
      mentions: this.#options.mentions,
      part: "comment-body",
    });
  }

  #pendingNoteTemplate(comment: WidgetPost): TemplateResult | typeof nothing {
    return comment.own && comment.status === "pending"
      ? html`<p data-cl-part="comment-note">${this.#messages.pendingNote}</p>`
      : nothing;
  }

  #maskedNoteTemplate(comment: WidgetPost): TemplateResult | typeof nothing {
    return comment.own && comment.masked && comment.body !== null
      ? html`<p data-cl-part="comment-note">${this.#messages.maskedNote}</p>`
      : nothing;
  }

  /** What only its author is told: that it's held, shown to fewer people, or partly hidden. */
  #noteTemplate(comment: WidgetPost): TemplateResult | typeof nothing {
    if (comment.own && comment.status === "limited")
      return html`<p data-cl-part="comment-note">${this.#messages.limitedNote}</p>`;
    const pending = this.#pendingNoteTemplate(comment);
    return pending === nothing ? this.#maskedNoteTemplate(comment) : pending;
  }

  #likeButtonTemplate(comment: WidgetPost): TemplateResult | typeof nothing {
    if (!this.#thread?.settings.reactions) return nothing;
    const m = this.#messages;
    const likeCount =
      comment.likes > 0
        ? formatPluralCount(comment.likes, m, { singular: "likes", plural: "likes" }, this.#lang())
        : "";
    return html`<button
      type="button"
      data-cl-button="bare"
      data-cl-part="comments-action"
      aria-label=${likeCount ? `${m.like} · ${likeCount}` : m.like}
      aria-pressed=${String(comment.liked)}
      data-cl-focus=${`like:${comment.id}`}
      ?disabled=${comment.own || Boolean(this.#restriction)}
      @click=${() => void this.#toggleLike(comment)}
    >${iconTemplate("like", this.#options.icons)}${likeCount || nothing}</button>`;
  }

  /** Someone who isn't signed in can press it, and is asked to. */
  #replyButtonTemplate(comment: WidgetPost): TemplateResult | typeof nothing {
    const signedIn = Boolean(this.#session);
    if (
      this.#thread?.status === "closed" ||
      (signedIn && this.#restriction) ||
      comment.depth >= POST_MAX_DEPTH ||
      !isVisible(comment)
    )
      return nothing;
    return html`<button
      type="button"
      data-cl-button="bare"
      data-cl-part="comments-action"
      aria-expanded=${String(this.#replyingTo === comment.id)}
      data-cl-focus=${`reply-button:${comment.id}`}
      @click=${() => {
        if (!signedIn) return void this.#requestSignIn();
        this.#replyingTo = comment.id;
        this.#editing = this.#reporting = undefined;
        this.#focusAfterRender = `reply:${comment.id}`;
        this.#render();
      }}
    >${this.#messages.reply}</button>`;
  }

  #replyFormTemplate(comment: WidgetPost): TemplateResult | typeof nothing {
    return this.#replyingTo === comment.id && this.#session
      ? this.#composerTemplate(`reply:${comment.id}`, comment)
      : nothing;
  }

  #editButtonTemplate(comment: WidgetPost): TemplateResult | typeof nothing {
    if (!comment.own || this.#restriction) return nothing;
    return html`<button
      type="button"
      data-cl-button="bare"
      data-cl-part="comments-action"
      data-cl-focus=${`edit-button:${comment.id}`}
      @click=${() => {
        this.#editing = comment.id;
        this.#replyingTo = this.#reporting = undefined;
        this.#drafts.set(`edit:${comment.id}`, comment.body ?? "");
        this.#focusAfterRender = `edit:${comment.id}`;
        this.#render();
      }}
    >${this.#messages.edit}</button>`;
  }

  #deleteButtonTemplate(comment: WidgetPost): TemplateResult | typeof nothing {
    if (!comment.own || this.#confirmingDelete === comment.id) return nothing;
    return html`<button
      type="button"
      data-cl-button="bare"
      data-cl-part="comments-action"
      data-cl-focus=${`delete:${comment.id}`}
      @click=${() => {
        this.#confirmingDelete = comment.id;
        this.#focusAfterRender = `delete-confirm:${comment.id}`;
        this.#render();
      }}
    >${this.#messages.delete}</button>`;
  }

  #confirmDeleteTemplate(comment: WidgetPost): TemplateResult | typeof nothing {
    if (!comment.own || this.#confirmingDelete !== comment.id) return nothing;
    const m = this.#messages;
    return html`
      <span data-cl-part="comments-confirm" role="group" aria-label=${m.delete}>
        <span>${m.deleteConfirm}</span>
        <button
          type="button"
          data-cl-button="bare"
          data-cl-part="comments-action"
          data-cl-tone="danger"
          data-cl-focus=${`delete-confirm:${comment.id}`}
          ?disabled=${this.#busy.has(`delete:${comment.id}`)}
          @click=${() => void this.#delete(comment)}
        >${m.delete}</button>
        <button
          type="button"
          data-cl-button="bare"
          data-cl-part="comments-action"
          @click=${() => {
            this.#confirmingDelete = undefined;
            this.#focusAfterRender = `delete:${comment.id}`;
            this.#render();
          }}
        >${m.cancel}</button>
      </span>
    `;
  }

  #reportButtonTemplate(comment: WidgetPost): TemplateResult | typeof nothing {
    if (comment.own || !isVisible(comment)) return nothing;
    return html`<button
      type="button"
      data-cl-button="bare"
      data-cl-part="comments-action"
      data-cl-focus=${`report-button:${comment.id}`}
      @click=${() => {
        this.#commentMenuId = undefined;
        if (!this.#session) {
          this.#render();
          return void this.#requestSignIn();
        }
        this.#reporting = comment.id;
        this.#replyingTo = this.#editing = undefined;
        this.#focusAfterRender = `report:${comment.id}`;
        this.#render();
      }}
    >${this.#messages.report}</button>`;
  }

  #moreMenuTemplate(comment: WidgetPost): TemplateResult | typeof nothing {
    const report = this.#reportButtonTemplate(comment);
    if (report === nothing) return nothing;
    const menuId = this.#commentMenuDomId(comment.id);
    const menuOpen = this.#commentMenuId === comment.id;
    return html`<div data-cl-part="comment-more-menu">
      <button
        type="button"
        data-cl-button="bare"
        data-cl-part="comment-more-toggle"
        aria-label=${this.#messages.moreActions}
        aria-expanded=${menuOpen ? "true" : "false"}
        aria-controls=${menuId}
        data-cl-focus=${`more-button:${comment.id}`}
        @click=${() => {
          if (this.#commentMenuId === comment.id) this.#closeCommentMenu(true);
          else {
            this.#accountOpen = false;
            this.#confirmingAccountDelete = false;
            this.#commentMenuId = comment.id;
            this.#render();
          }
        }}
      >${iconTemplate("more", this.#options.icons)}</button>
      <div data-cl-part="comment-more-actions" id=${menuId} ?hidden=${!menuOpen}>${report}</div>
    </div>`;
  }

  #onSecondaryFormKeyDown(event: KeyboardEvent, comment: WidgetPost) {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.isComposing) {
      event.preventDefault();
      (event.currentTarget as HTMLTextAreaElement).form?.requestSubmit();
    } else if (event.key === "Escape") {
      event.preventDefault();
      this.#closeForms(comment);
    }
  }

  #editTemplate(comment: WidgetPost): TemplateResult {
    const m = this.#messages;
    const key: DraftKey = `edit:${comment.id}`;
    const busy = this.#busy.has(key);
    const hasError = this.#errors.has(key);
    return html`
      <form
        data-cl-part="comments-composer"
        aria-label=${m.edit}
        @submit=${(event: SubmitEvent) => {
          event.preventDefault();
          void this.#saveEdit(comment);
        }}
      >
        <textarea
          data-cl-part="comments-input"
          rows="3"
          maxlength=${POST_BODY_MAX_LENGTH}
          aria-label=${m.edit}
          aria-invalid=${hasError ? "true" : nothing}
          aria-describedby=${hasError ? this.#errorId(key) : nothing}
          required
          data-cl-focus=${key}
          .value=${live(this.#drafts.get(key) ?? comment.body ?? "")}
          @input=${(event: InputEvent) => {
            const val = (event.currentTarget as HTMLTextAreaElement).value;
            this.#drafts.set(key, val);
            if (this.#errors.get(key) === m.commentEmpty && val.trim()) {
              this.#errors.delete(key);
              this.#render();
            }
          }}
          @keydown=${(event: KeyboardEvent) => this.#onSecondaryFormKeyDown(event, comment)}
        ></textarea>
        <div data-cl-part="comments-buttons">
          ${this.#submitButtonTemplate(m.save, busy)}
          <button
            type="button"
            data-cl-button="outline"
            @click=${() => this.#closeForms(comment)}
          >${m.cancel}</button>
        </div>
        ${this.#errorTemplate(key)}
      </form>
    `;
  }

  #reportTemplate(comment: WidgetPost): TemplateResult {
    const m = this.#messages;
    const key: DraftKey = `report:${comment.id}`;
    return html`
      <form
        data-cl-part="comments-composer"
        aria-label=${m.report}
        @submit=${(event: SubmitEvent) => {
          event.preventDefault();
          void this.#report(comment);
        }}
      >
        <textarea
          data-cl-part="comments-input"
          rows="2"
          maxlength=${POST_REPORT_REASON_MAX_LENGTH}
          aria-label=${m.reportReason}
          placeholder=${m.reportReason}
          data-cl-focus=${key}
          .value=${live(this.#drafts.get(key) ?? "")}
          @input=${(event: InputEvent) => {
            this.#drafts.set(key, (event.currentTarget as HTMLTextAreaElement).value);
          }}
          @keydown=${(event: KeyboardEvent) => this.#onSecondaryFormKeyDown(event, comment)}
        ></textarea>
        <div data-cl-part="comments-buttons">
          ${this.#submitButtonTemplate(m.reportSend, this.#busy.has(key))}
          <button
            type="button"
            data-cl-button="outline"
            @click=${() => this.#closeForms(comment)}
          >${m.cancel}</button>
        </div>
        ${this.#errorTemplate(key)}
      </form>
    `;
  }
}

/**
 * Whether an SSO token should stay suppressed because the reader signed out or deleted their
 * account on this project. Clears only when an author ID was recorded and the incoming token
 * belongs to a different author (`claims.a.u`).
 */
export const shouldStaySignedOutForToken = (
  stayedOut: boolean,
  stayedOutAuthor: string | null,
  tokenAuthorId: string | undefined,
): boolean => {
  if (!stayedOut) return false;
  if (!stayedOutAuthor || !tokenAuthorId) return true;
  return tokenAuthorId === stayedOutAuthor;
};

export { reportWidgetLoadError };

const codeOf = (error: unknown) =>
  error instanceof CommentsApiError || error instanceof HumanCheckError ? error.code : undefined;

const FATAL_LOAD_ERRORS = new Set([
  "project/origin-not-allowed",
  "project/not-found",
  "discussions/disabled",
]);

/** Whether the API refused the reader's session: it ended or expired. */
const isSessionError = (error: unknown) => {
  const code = codeOf(error);
  return code === "author/session-invalid" || code === "author/session-required";
};

const relativeFormatters = new Map<string, Intl.RelativeTimeFormat>();

const formatAbsoluteTime = (time: Date, lang: string | undefined, timeZone?: string) => {
  try {
    return formatDateTime(time, lang, timeZone);
  } catch {
    return time.toISOString();
  }
};

/** A comment's time in the page's language, using relative time within 7 days in the past. */
const formatCommentTime = (time: Date, lang: string | undefined, timeZone?: string) => {
  const key = lang ?? "";
  const diffSeconds = Math.round((time.getTime() - Date.now()) / 1000);
  if (
    diffSeconds <= 0 &&
    -diffSeconds < 7 * 86_400 &&
    typeof Intl.RelativeTimeFormat !== "undefined"
  ) {
    try {
      let rel = relativeFormatters.get(key);
      if (!rel) {
        rel = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
        if (relativeFormatters.size >= 32) {
          const oldest = relativeFormatters.keys().next().value;
          if (oldest !== undefined) relativeFormatters.delete(oldest);
        }
        relativeFormatters.set(key, rel);
      }
      const absSeconds = -diffSeconds;
      if (absSeconds < 60) return rel.format(diffSeconds, "second");
      if (absSeconds < 3600) return rel.format(Math.round(diffSeconds / 60), "minute");
      if (absSeconds < 86_400) return rel.format(Math.round(diffSeconds / 3600), "hour");
      return rel.format(Math.round(diffSeconds / 86_400), "day");
    } catch {
      // Fallback to absolute date format below.
    }
  }
  return formatAbsoluteTime(time, lang, timeZone);
};

/**
 * Mounts the comments widget into `root`, which it owns the children of: the thread's comments
 * with their replies, the comment box, sign-in, likes, reports, live updates and the signed-in
 * commenter's own account. Call `update` with new options and `destroy` when it is removed.
 */
export const createCommentsWidget = (
  root: HTMLElement,
  options: CommentsWidgetOptions,
  /** Called once when the thread or its error replaces the loading state. */
  onFirstRender?: () => void,
): CommentsWidget => new CommentsWidgetView(root, options, { onFirstRender });

/** What `CalmLensComments.Root` takes. */
export interface CommentsRootOptions extends CommentsWidgetOptions {
  /** An anonymous first page, to show in the server's HTML and until the reader's thread loads. */
  initialPage?: CommentsInitialPage;
}

/** Runs the widget in `root`, drawing only the parts the app gave a place in `layout`. */
export const createCommentsPieces = (
  root: HTMLElement,
  { initialPage: page, ...options }: CommentsRootOptions,
  layout: PieceLayout,
): CommentsWidget => new CommentsWidgetView(root, options, { layout, page });

/** The widget's parts as they're first drawn, for a layout of the app's own. */
export const commentsPieces = ({
  initialPage: page,
  ...options
}: CommentsRootOptions): PiecesPreview<CommentsWidgetState> => {
  const view = new CommentsWidgetView(ServerRoot.element(), options, { composed: true, page });
  return { templates: (name, key) => view.piece(name, key), state: view.state };
};

/** A thread's first page as HTML, as someone who isn't signed in sees it, or that it's loading. */
export const commentsPreviewHtml = (
  options: CommentsWidgetOptions,
  page?: CommentsInitialPage,
  lang?: string,
): string => new CommentsWidgetView(ServerRoot.element(lang), options, { page }).html();
