import { subscribeToComments } from "./Live";
// The comments widget's core: a thread's comments, the comment box, sign-in, likes, reports,
// edits, live updates and the commenter's own account, rendered into an element it owns the
// children of. `<calmlens-comments>` and the React, Vue and Svelte components mount it.

import { decodeAuthorToken } from "../../contract/AuthorToken";
import {
  AUTHOR_NAME_MAX_LENGTH,
  POST_ATTACHMENTS_MAX,
  POST_BODY_MAX_LENGTH,
  POST_MAX_DEPTH,
  POST_REPORT_REASON_MAX_LENGTH,
} from "../../contract/Discussions";
import { type HumanCheckRequiredDetails, humanCheckAppearance } from "../../contract/HumanCheck";
import { createBrandLogo } from "../BrandLogo";
import { floatHumanCheckFrame } from "../BrowserHumanCheck";
import { widgetButton, widgetButtonAttrs } from "../Button";
import { renderComposerView } from "../composer/View";
import { type Child, el } from "../Dom";
import { createIcon, createSpinner, type WidgetIcons } from "../Icons";
import { isUploadItemBusy } from "../Messages";
import { applySiteTheme } from "../SiteTheme";
import type { UploadController, UploadControllerOptions, UploadItem } from "../UploadController";
import {
  COMMENTS_BRANDING_URL,
  CommentsApi,
  CommentsApiError,
  type CommentsFetch,
  type DiscussionLiveMessage,
  type DiscussionSort,
  humanCheckRequired,
  type WidgetAuthor,
  type WidgetPost,
  type WidgetPostPage,
} from "./Api";
import { type HumanCheck, HumanCheckError, renderHumanCheck } from "./HumanCheck";
import {
  type CommentsMessages,
  commentsErrorMessage,
  formatCommentsMessage,
  resolveCommentsMessages,
} from "./Messages";
import {
  readAuthorSession,
  readSignedOut,
  type SavedAuthorSession,
  writeAuthorSession,
  writeSignedOut,
} from "./Session";

export type CommentsThread = WidgetPostPage["thread"];

/** An author token, or `null`/`undefined` when your page's user isn't signed in. */
export type AuthorTokenSource = () =>
  | string
  | null
  | undefined
  | Promise<string | null | undefined>;

const isSsoSession = (session: SavedAuthorSession | undefined) =>
  Boolean(session && (session.token !== undefined || !session.author.authorId.startsWith("athr_")));

export interface CommentsWidgetOptions {
  /** The project's ID, `proj_…`. */
  project: string;
  namespace?: string;
  /** Your identifier for the page, such as an article ID or its canonical URL. */
  thread: string;
  /** The page's URL, used in reply emails. */
  url?: string;
  /** The page's title. */
  title?: string;
  /** A token your server signed for its signed-in user, for single sign-on. */
  token?: string;
  /** Returns an author token for your page's signed-in user, or nothing when signed out. */
  getToken?: AuthorTokenSource;
  /** The order the thread opens in, instead of the project's. */
  sort?: DiscussionSort;
  /** The API's base URL, `https://api.calmlens.com/v1` by default. */
  baseUrl?: string;
  /**
   * The CDN's base URL, `https://cdn.calmlens.com/v1` by default. The email sign-in's human check
   * runs in a page from it.
   */
  cdnBaseUrl?: string;
  /** Replaces some or all of the text the widget shows. */
  messages?: Partial<CommentsMessages>;
  icons?: WidgetIcons;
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

/** The widget mounted into an element. */
export interface CommentsWidget {
  /** Shows new options: the thread loads again only when the project, thread or sort changed. */
  update(options: CommentsWidgetOptions): void;
  /** Closes the live connection and empties the element. */
  destroy(): void;
}

/** A grey shape standing in for text or a control while the thread loads. */
const bone = (shape: string, attributes: Record<string, string> = {}) =>
  el("span", { "data-cl-part": "comments-bone", "data-cl-shape": shape, ...attributes });

/**
 * A comment as it loads: an avatar circle, the author's name and `lines` lines of text, in the
 * real comment's box. Hidden from assistive tech: the loading status speaks for it.
 */
const skeletonComment = (lines: number) =>
  el("div", { "data-cl-part": "comment", "data-cl-skeleton": true, "aria-hidden": "true" }, [
    el("div", { "data-cl-part": "comment-header" }, [bone("avatar"), bone("name")]),
    ...Array.from({ length: lines }, (_, index) =>
      bone(index === lines - 1 ? "last-line" : "line"),
    ),
  ]);

/**
 * How tall each thread's widget last was in this page, by project and thread, so the widget made
 * again for a thread (such as on returning to a tab) reserves the same space while it loads.
 */
const MAX_THREAD_HEIGHTS = 100;
const threadHeights = new Map<string, number>();
const threadKey = (options: CommentsWidgetOptions) =>
  JSON.stringify([options.baseUrl, options.project, options.namespace, options.thread]);
const rememberThreadHeight = (key: string, height: number) => {
  if (threadHeights.has(key)) threadHeights.delete(key);
  else if (threadHeights.size >= MAX_THREAD_HEIGHTS) {
    const oldest = threadHeights.keys().next().value;
    if (oldest !== undefined) threadHeights.delete(oldest);
  }
  threadHeights.set(key, height);
};

const sameCommentsMessages = (first: CommentsMessages, second: CommentsMessages) => {
  if (first === second) return true;
  for (const key of Object.keys(first) as (keyof CommentsMessages)[]) {
    if (first[key] !== second[key]) return false;
  }
  return true;
};

const button = (
  label: string | SVGSVGElement,
  onClick: () => void,
  attributes: Record<string, string | number | boolean | undefined> = {},
) => {
  const node = el(
    "button",
    { ...widgetButton("bare", { part: "comments-action" }), ...attributes },
    [label],
  );
  node.addEventListener("click", onClick);
  return node;
};

let ids = 0;
const nextId = (name: string) => `calmlens-comments-${name}-${++ids}`;

/** A reply composer, edit or report form's key in the drafts. */
/** How long an announcement stays in the live region after it's made. */
const ANNOUNCEMENT_MS = 5000;

type DraftKey = "root" | `reply:${string}` | `edit:${string}` | `report:${string}`;

type SignInStep = { step: "idle" } | { step: "email" } | { step: "code"; email: string };

const isVisible = (comment: WidgetPost) =>
  comment.status === "published" || comment.status === "limited";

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

class CommentsWidgetView implements CommentsWidget {
  readonly #root: HTMLElement;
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
  #state: "loading" | "loaded" | "error" | "disabled" = "loading";
  #busy = new Set<string>();
  #drafts = new Map<DraftKey, string>();
  #replyingTo?: string;
  #editing?: string;
  #reporting?: string;
  #confirmingDelete?: string;
  #confirmingAccountDelete = false;
  #signIn: SignInStep = { step: "idle" };
  /** A form's error, by the form's key. */
  #errors = new Map<string, string>();
  #humanCheck?: HumanCheck;
  /** The human check running before a comment is posted, shared by posts waiting on it. */
  #passing?: Promise<void>;
  #postCheck?: HumanCheck;
  /** The comment box the post check is for, and whether the reader has it to answer now. */
  #postCheckKey: DraftKey = "root";
  #postCheckShown = false;
  #unsubscribe?: () => void;
  #load?: AbortController;
  #destroyed = false;
  #tokenTried?: string;
  /** The reader signed out or deleted their account here: only Sign in signs them in again. */
  #stayedOut = false;
  #sessionReported = false;
  readonly #ids = {
    heading: nextId("heading"),
    live: nextId("live"),
    accountMenu: nextId("account-menu"),
  };
  #announcer!: HTMLElement;
  #announcing?: ReturnType<typeof setTimeout>;
  #content!: HTMLElement;
  readonly #heading = el("h2", {
    "data-cl-part": "comments-title",
    id: this.#ids.heading,
    tabindex: -1,
    "data-cl-focus": "heading",
  });
  readonly #sortCaption = el("span");
  readonly #sortSelect = el("select", {
    "data-cl-part": "comments-select",
    "data-cl-focus": "sort",
  });
  readonly #sortLabel = el("label", { "data-cl-part": "comments-sort" }, [
    this.#sortCaption,
    this.#sortSelect,
  ]);
  readonly #headerAccount = el("div", { "data-cl-part": "comments-header-account" });
  readonly #headerControls = el("div", { "data-cl-part": "comments-header-controls" }, [
    this.#headerAccount,
  ]);
  readonly #header = el("div", { "data-cl-part": "comments-header" }, [
    this.#heading,
    this.#headerControls,
  ]);
  readonly #body = el("div", { "data-cl-part": "comments-body" });
  /** The height the loading thread keeps, from its last visit or the thread shown before it. */
  #reserved?: number;
  /** Notes each loaded thread's height (an element being removed has none, so not at the end). */
  #sizes?: ResizeObserver;
  /** An element to focus after the next render, by its `data-cl-focus` key. */
  #focusAfterRender?: string;

  #onFirstRender?: () => void;

  constructor(root: HTMLElement, options: CommentsWidgetOptions, onFirstRender?: () => void) {
    this.#onFirstRender = onFirstRender;
    this.#root = root;
    root.setAttribute("data-cl-widget", "comments");
    root.setAttribute("role", "region");
    root.setAttribute("aria-labelledby", this.#ids.heading);
    this.#content = el("div", { "data-cl-part": "comments-content" });
    this.#sortSelect.addEventListener(
      "change",
      () => void this.#changeSort(this.#sortSelect.value as DiscussionSort),
    );
    this.#content.append(this.#header, this.#body);
    // The live region stays in the page across renders, so announcements are read.
    this.#announcer = el("div", {
      "data-cl-part": "sr",
      id: this.#ids.live,
      role: "status",
      "aria-live": "polite",
    });
    root.replaceChildren(this.#content, this.#announcer);
    if (typeof ResizeObserver !== "undefined") {
      this.#sizes = new ResizeObserver(([entry]) => {
        const height =
          entry?.borderBoxSize?.[0]?.blockSize ?? this.#content.getBoundingClientRect().height;
        if (this.#state === "loaded" && height && this.#currentHeightKey)
          rememberThreadHeight(this.#currentHeightKey, height);
      });
      this.#sizes.observe(this.#content);
    }
    root.addEventListener("keydown", this.#onKeyDown);
    root.ownerDocument.addEventListener("pointerdown", this.#onPointerDown);
    this.update(options);
  }

  /** Escape closes the account menu and returns focus to its button. */
  readonly #onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || !this.#accountOpen) return;
    event.preventDefault();
    this.#closeAccountMenu(true);
  };

  /** A click outside the account menu closes it. */
  readonly #onPointerDown = (event: PointerEvent) => {
    if (!this.#accountOpen) return;
    const inside = event
      .composedPath()
      .some(
        (node) =>
          node instanceof Element && node.getAttribute("data-cl-part") === "comments-account-menu",
      );
    if (!inside) this.#closeAccountMenu(false);
  };

  #closeAccountMenu(returnFocus: boolean) {
    const hadConfirm = this.#confirmingAccountDelete;
    this.#accountOpen = false;
    this.#confirmingAccountDelete = false;
    if (!hadConfirm && this.#toggleAccountPanel(returnFocus)) return;
    if (returnFocus) this.#focusAfterRender = "account";
    this.#render();
  }

  #toggleAccountPanel(returnFocus: boolean) {
    const toggle = this.#content.querySelector<HTMLButtonElement>('[data-cl-focus="account"]');
    const panel = this.#content.querySelector<HTMLElement>(`#${CSS.escape(this.#ids.accountMenu)}`);
    if (!toggle || !panel) return false;
    panel.hidden = !this.#accountOpen;
    toggle.setAttribute("aria-expanded", this.#accountOpen ? "true" : "false");
    if (returnFocus) toggle.focus({ preventScroll: true });
    return true;
  }

  update(options: CommentsWidgetOptions): void {
    const previous = this.#options;
    const prevMessages = this.#messages;
    let messagesChanged = false;
    this.#options = options;
    if (!previous || previous.messages !== options.messages) {
      this.#messages = resolveCommentsMessages(options.messages);
      messagesChanged = !previous || !sameCommentsMessages(prevMessages, this.#messages);
    }
    if (messagesChanged || options.icons !== previous?.icons) {
      const m = this.#messages;
      this.#sortCaption.textContent = m.sort;
      const sortOption = (value: DiscussionSort, label: string) => {
        const icon = createIcon("check", options.icons);
        icon.setAttribute("data-cl-part", "comments-select-check");
        return el("option", { value }, [label, icon]);
      };
      this.#sortSelect.replaceChildren(
        sortOption("newest", m.sortNewest),
        sortOption("oldest", m.sortOldest),
        sortOption("top", m.sortTop),
      );
      this.#sortSelect.value = this.#sort;
    }
    const key = threadKey(options);
    const tokenChanged = options.token !== previous?.token;
    const getTokenChanged = options.getToken !== previous?.getToken;
    const ssoRemoved = Boolean(
      (previous?.token || previous?.getToken) && !options.token && !options.getToken,
    );
    if (key !== this.#key) {
      // The thread shown so far keeps its height for the next one, until that one has loaded.
      const shown = this.#currentHeightKey ? threadHeights.get(this.#currentHeightKey) : undefined;
      this.#key = key;
      this.#currentHeightKey = key;
      this.#reserved = threadHeights.get(key) ?? shown;
      const projectChanged =
        previous?.namespace !== options.namespace ||
        previous?.project !== options.project ||
        previous?.baseUrl !== options.baseUrl;
      if (projectChanged) {
        this.#api = new CommentsApi({
          projectId: options.project,
          namespace: options.namespace,
          baseUrl: options.baseUrl,
          fetch: options.fetch,
        });
        this.#session = readAuthorSession(options.project);
        this.#stayedOut = readSignedOut(options.project);
        this.#api.session = this.#session?.session;
        this.#tokenTried = undefined;
        this.#sessionReported = false;
      }
      if (ssoRemoved) this.#tokenTried = undefined;
      void this.#reload({ ssoRemoved });
      return;
    }
    if (previous.sort !== options.sort) {
      if (
        this.#thread &&
        !tokenChanged &&
        !getTokenChanged &&
        Boolean(options.live ?? true) === Boolean(previous?.live ?? true) &&
        (this.#state === "loaded" || (this.#state === "loading" && this.#comments.length))
      ) {
        const sort = options.sort ?? this.#thread.settings.sort;
        this.#sortSelect.value = sort;
        void this.#changeSort(sort);
      } else {
        if (ssoRemoved) this.#tokenTried = undefined;
        void this.#reload({ ssoRemoved });
      }
      return;
    }
    // A `getToken` set or changed after the widget was made tries SSO again; removing `token`
    // (or `getToken`) while signed in through SSO ends the session cleanly.
    // A sign-in for someone else reloads the thread: which comments are the reader's own changed.
    if (tokenChanged || getTokenChanged) {
      if (ssoRemoved) this.#tokenTried = undefined;
      void this.#trySingleSignOn(ssoRemoved).then((changed) => {
        if (changed) void this.#reload({ checkSso: false });
      });
    }
    if (Boolean(options.live ?? true) !== Boolean(previous?.live ?? true)) this.#connect();
    const visualChanged =
      messagesChanged ||
      options.icons !== previous?.icons ||
      Boolean(options.getToken || options.onSignInRequest) !==
        Boolean(previous?.getToken || previous?.onSignInRequest);
    if (visualChanged) this.#render();
  }

  destroy(): void {
    this.#destroyed = true;
    this.#sizes?.disconnect();
    this.#root.removeEventListener("keydown", this.#onKeyDown);
    this.#root.ownerDocument.removeEventListener("pointerdown", this.#onPointerDown);
    clearTimeout(this.#avatarPoll);
    for (const key of [...this.#attachments.keys()]) this.#dropAttachments(key);
    this.#load?.abort();
    this.#disconnect();
    this.#humanCheck?.remove();
    this.#postCheck?.remove();
    clearTimeout(this.#announcing);
    this.#root.replaceChildren();
    this.#root.removeAttribute("data-cl-widget");
    this.#root.removeAttribute("data-cl-state");
    this.#root.removeAttribute("role");
    this.#root.removeAttribute("aria-labelledby");
    applySiteTheme(this.#root, undefined);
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
    const abort = this.#startLoad();
    this.#state = "loading";
    this.#comments = [];
    this.#byId.clear();
    this.#nextCursor = null;
    this.#replyCursors.clear();
    this.#disconnect();
    this.#render();
    let sso: Promise<boolean> | undefined;
    try {
      const list = () =>
        this.#api.listComments({
          thread: this.#options.thread,
          sort: this.#options.sort ?? this.#thread?.settings.sort,
        });
      const listWithRetry = async () => {
        try {
          return await list();
        } catch (error) {
          // A session that ended elsewhere, such as the reader erasing their account or your server
          // ending their sessions, signs them out (and in again from your page's token) before the
          // thread loads, rather than failing it.
          if (!this.#session || !isSessionError(error)) throw error;
          this.#setSession(undefined);
          this.#tokenTried = undefined;
          await this.#trySingleSignOn();
          if (abort.signal.aborted) return undefined;
          return await list();
        }
      };
      const parallelPublic =
        checkSso &&
        !ssoRemoved &&
        !this.#session &&
        !this.#options.token &&
        Boolean(this.#options.getToken) &&
        !this.#stayedOut;
      let page: Awaited<ReturnType<typeof list>> | undefined;
      if (parallelPublic) {
        const publicList = list();
        publicList.catch(() => {});
        sso = this.#trySingleSignOn(ssoRemoved);
        const [signedIn, publicPage] = await Promise.all([sso, publicList]);
        if (abort.signal.aborted) return;
        page = signedIn && this.#session ? await listWithRetry() : publicPage;
      } else {
        if (checkSso) {
          sso = this.#trySingleSignOn(ssoRemoved);
          await sso;
          if (abort.signal.aborted) return;
        }
        page = await listWithRetry();
      }
      if (!page || abort.signal.aborted) return;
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
      if (abort.signal.aborted) return;
      await sso?.catch(() => false);
      if (abort.signal.aborted || this.#destroyed) return;
      if (error instanceof CommentsApiError && error.code === "discussions/disabled") {
        this.#state = "disabled";
      } else {
        this.#handleSessionError(error);
        this.#state = "error";
        const failure =
          error instanceof CommentsApiError
            ? error
            : new CommentsApiError("sdk/network-error", String(error));
        // Readers see only that comments couldn't load: the console tells the page's developers why.
        console.warn(`CalmLens comments couldn't load: ${failure.code}. ${failure.message}`);
        this.#options.onLoadError?.(failure);
      }
    } finally {
      if (sso && !abort.signal.aborted && !this.#destroyed && !this.#sessionReported) {
        this.#notifySessionChange(this.#session?.author ?? null);
      }
    }
    this.#reserved = undefined;
    this.#render();
    this.#onFirstRender?.();
    this.#onFirstRender = undefined;
  }

  async #changeSort(sort: DiscussionSort) {
    if (sort === this.#sort) return;
    const abort = this.#startLoad();
    this.#sort = sort;
    this.#state = "loading";
    // Keep the native select, its focus and the current page until the replacement arrives.
    this.#root.setAttribute("aria-busy", "true");
    try {
      const page = await this.#api.listComments({ thread: this.#options.thread, sort });
      if (abort.signal.aborted) return;
      this.#thread = page.thread;
      this.#comments = page.posts;
      this.#byId.clear();
      this.#index(page.posts);
      this.#nextCursor = page.nextCursor;
      this.#restriction = page.restriction;
      this.#replyCursors.clear();
      this.#state = "loaded";
    } catch {
      if (abort.signal.aborted) return;
      this.#state = "error";
    }
    this.#render();
  }

  async #loadMore() {
    if (this.#state !== "loaded" || !this.#nextCursor || this.#busy.has("more")) return;
    const load = this.#load;
    this.#busy.add("more");
    this.#render();
    try {
      const page = await this.#api.listComments({
        thread: this.#options.thread,
        sort: this.#sort,
        cursor: this.#nextCursor,
      });
      if (load?.signal.aborted) return;
      const added = page.posts.filter((comment) => !this.#byId.has(comment.id));
      this.#comments.push(...added);
      this.#index(added);
      this.#nextCursor = page.nextCursor;
      // Focus moves to the first new comment, so keyboard readers continue where they were.
      if (added[0]) this.#focusAfterRender = `comment:${added[0].id}`;
    } catch (error) {
      if (load?.signal.aborted) return;
      this.#errors.set("more", commentsErrorMessage(this.#messages, codeOf(error)));
    }
    this.#busy.delete("more");
    this.#render();
  }

  async #loadReplies(comment: WidgetPost) {
    const key = `replies:${comment.id}`;
    if (this.#busy.has(key)) return;
    this.#busy.add(key);
    this.#render();
    try {
      const page = await this.#api.listComments({
        thread: this.#options.thread,
        sort: "oldest",
        parentId: comment.id,
        cursor: this.#replyCursors.get(comment.id) ?? undefined,
      });
      const replies = (comment.replies ??= []);
      const added = page.posts.filter((reply) => !this.#byId.has(reply.id));
      replies.push(...added);
      this.#index(added);
      this.#replyCursors.set(comment.id, page.nextCursor);
      if (added[0]) this.#focusAfterRender = `comment:${added[0].id}`;
    } catch (error) {
      this.#errors.set(key, commentsErrorMessage(this.#messages, codeOf(error)));
    }
    this.#busy.delete(key);
    this.#render();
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
    );
  }

  #disconnect() {
    this.#unsubscribe?.();
    this.#unsubscribe = undefined;
  }

  #headingText(count = this.#thread?.postCount ?? 0) {
    const m = this.#messages;
    return this.#thread
      ? count === 1
        ? m.commentCountOne
        : formatCommentsMessage(m.commentCount, { count })
      : m.title;
  }

  #receive(message: DiscussionLiveMessage) {
    if (message.type === "count") {
      if (this.#thread) this.#thread = { ...this.#thread, postCount: message.postCount };
      this.#options.onCountChange?.(message.postCount);
      if (this.#heading.isConnected || this.#content.contains(this.#heading)) {
        this.#heading.textContent = this.#headingText(message.postCount);
        return;
      }
    } else if (message.type === "thread") {
      if (this.#thread) this.#thread = { ...this.#thread, status: message.status };
    } else if (message.type === "removed") {
      this.#removeComment(message.postId, "removed");
    } else if (message.type === "post") {
      const existing = this.#find(message.post.id);
      if (existing) {
        const featuredChanged = existing.featured !== message.post.featured;
        // Keep what this reader knows: their own like, and the replies already loaded.
        Object.assign(existing, {
          ...message.post,
          liked: existing.liked,
          own: existing.own,
          replies: existing.replies,
        });
        if (featuredChanged && !existing.parentId) this.#sortComments();
      } else {
        // Live copies go to every reader, so they never say whose post it is: one by the
        // signed-in reader, such as their own post a moderator restored, is still theirs.
        const comment = {
          ...message.post,
          own: message.post.author.authorId === this.#session?.author.authorId,
        };
        if (isVisible(comment) && this.#insert(comment))
          this.#announce(this.#messages.newCommentsOne);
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
    } else if (this.#sort === "oldest") {
      // Oldest first: new comments go last, once every earlier page has loaded.
      if (this.#nextCursor) return false;
      list.push(comment);
    } else if (comment.featured) {
      list.unshift(comment);
    } else {
      const firstUnfeatured = list.findIndex((item) => !item.featured);
      if (firstUnfeatured === -1) list.push(comment);
      else list.splice(firstUnfeatured, 0, comment);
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

  /** Follows your page's sign-in; resolves whether the signed-in reader changed. */
  async #trySingleSignOn(ssoRemoved = false): Promise<boolean> {
    const { token, getToken } = this.#options;
    const before = this.#session?.author.authorId;
    try {
      // A reader signed in through the project asks for a fresh token too, to see whether the project's
      // sign-in changed their name or picture.
      const signedInThroughSite = isSsoSession(this.#session);
      // A reader who signed out here stays out until they press Sign in.
      if (!this.#session && this.#stayedOut) return false;
      const asked = !token && getToken && (!this.#session || signedInThroughSite);
      const source = token ?? (asked ? await getToken() : undefined);
      if (this.#destroyed || this.#options.token !== token || this.#options.getToken !== getToken)
        return false;
      if (!source) {
        // Your page signed its user out (or removed its token): so does the widget, on the server
        // too, so the next person on this browser can't post as them.
        if ((asked || ssoRemoved) && isSsoSession(this.#session)) {
          const ended = this.#session!.session;
          this.#setSession(undefined);
          await this.#api.endSession(ended).catch(() => {});
          if (!this.#destroyed) this.#render();
          return !this.#destroyed;
        }
        return false;
      }
      if (source === this.#tokenTried) return false;
      const claims = decodeAuthorToken(source)?.claims;
      const fromToken = claims && { name: claims.n, avatarUrl: claims.a ?? null };
      this.#tokenTried = source;
      // A saved session for the same user stays, following the token's name and picture in the
      // background; another user's token replaces it.
      if (this.#session && claims && this.#session.author.authorId === claims.u) {
        const known = this.#session.token;
        if (known?.name !== fromToken?.name || known?.avatarUrl !== fromToken?.avatarUrl)
          void this.#syncProfile(source, fromToken);
        return false;
      }
      const authenticated = await this.#api.signInWithToken(source, { silent: true });
      if (this.#destroyed || this.#options.token !== token || this.#options.getToken !== getToken)
        return false;
      this.#setSession({
        ...authenticated,
        token: fromToken,
      });
    } catch (error) {
      // A reader whose profile was deleted stays signed out until they press Sign in.
      if (codeOf(error) !== "author/erased")
        this.#errors.set("sign-in", commentsErrorMessage(this.#messages, codeOf(error)));
    }
    this.#render();
    return this.#session?.author.authorId !== before;
  }

  /** Refreshes the reader's profile from a newer token; a failure keeps the profile they have. */
  async #syncProfile(token: string, fromToken: SavedAuthorSession["token"]) {
    try {
      const author = await this.#api.syncProfile(token);
      if (!this.#session || this.#session.author.authorId !== author.authorId) return;
      this.#session = { ...this.#session, token: fromToken };
      this.#updateAuthor(author);
      this.#render();
    } catch (error) {
      this.#handleSessionError(error);
      this.#render();
    }
  }

  #notifySessionChange(author: WidgetAuthor | null) {
    this.#sessionReported = true;
    this.#options.onSessionChange?.(author);
  }

  #setSession(session: SavedAuthorSession | undefined) {
    this.#session = session;
    this.#restriction = null;
    if (!session) this.#tokenTried = undefined;
    if (session && this.#stayedOut) {
      this.#stayedOut = false;
      writeSignedOut(this.#options.project, false);
    }
    this.#api.session = session?.session;
    // A pass belongs to the author it was issued to.
    this.#api.humanPass = undefined;
    clearTimeout(this.#avatarPoll);
    if (!session) for (const key of [...this.#attachments.keys()]) this.#dropAttachments(key);
    writeAuthorSession(this.#options.project, session);
    this.#signIn = { step: "idle" };
    this.#errors.delete("sign-in");
    this.#notifySessionChange(session?.author ?? null);
  }

  /** An expired or ended session signs the reader out. */
  #handleSessionError(error: unknown) {
    if (isSessionError(error) && this.#session) this.#setSession(undefined);
  }

  async #requestSignIn() {
    const { signIn } = this.#thread?.settings ?? { signIn: { sso: true, email: true } };
    if (signIn.sso && (this.#options.token || this.#options.getToken)) {
      this.#tokenTried = undefined;
      const token = this.#options.token ?? (await this.#options.getToken?.());
      if (token) {
        this.#tokenTried = token;
        const claims = decodeAuthorToken(token)?.claims;
        try {
          this.#setSession({
            ...(await this.#api.signInWithToken(token)),
            token: claims && { name: claims.n, avatarUrl: claims.a ?? null },
          });
        } catch (error) {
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
      this.#focusAfterRender = "email";
      this.#render();
    } else {
      this.#options.onSignInRequest?.();
    }
  }

  async #sendCode(email: string) {
    this.#busy.add("sign-in");
    this.#render();
    try {
      let turnstileToken: string | undefined;
      if (this.#humanCheck) {
        turnstileToken = await this.#humanCheck.token();
        this.#humanCheck.reset();
      }
      await this.#api.sendEmailCode(email, turnstileToken);
      this.#humanCheck?.remove();
      this.#humanCheck = undefined;
      this.#signIn = { step: "code", email };
      this.#errors.delete("sign-in");
      this.#focusAfterRender = "code";
      this.#announce(formatCommentsMessage(this.#messages.codeSent, { email }));
    } catch (error) {
      this.#errors.set("sign-in", commentsErrorMessage(this.#messages, codeOf(error)));
    }
    this.#busy.delete("sign-in");
    this.#render();
  }

  async #verifyCode(email: string, code: string, name: string) {
    this.#busy.add("sign-in");
    this.#render();
    try {
      this.#setSession(await this.#api.signInWithEmail({ email, code, ...(name ? { name } : {}) }));
      this.#focusAfterRender = "composer";
      this.#announce(
        formatCommentsMessage(this.#messages.signedInAs, {
          name: this.#session?.author.name ?? "",
        }),
      );
    } catch (error) {
      this.#errors.set("sign-in", commentsErrorMessage(this.#messages, codeOf(error)));
    }
    this.#busy.delete("sign-in");
    this.#render();
  }

  #signOut() {
    // Ends the session on the server too, so the token can't be used again from anywhere.
    const ended = this.#session?.session;
    if (ended) this.#api.endSession(ended).catch(() => {});
    this.#stayOut();
    this.#setSession(undefined);
    // Their own pending comments are no longer theirs to see.
    void this.#reload();
  }

  #stayOut() {
    this.#stayedOut = true;
    writeSignedOut(this.#options.project, true);
  }

  // ------ Acting on comments

  async #post(key: DraftKey, parent?: WidgetPost) {
    const body = (this.#drafts.get(key) ?? "").trim();
    if (!body || this.#busy.has(key)) return;
    this.#busy.add(key);
    this.#errors.delete(key);
    this.#announce("");
    this.#render();
    try {
      // The comment's pictures and videos finish uploading first: it posts with what uploaded.
      const bundleId = await this.#uploadedAttachments(key);
      const send = () =>
        this.#api.postComment({
          thread: threadDetails(this.#options),
          ...(parent ? { parentId: parent.id } : {}),
          body,
          ...(bundleId ? { bundleId } : {}),
        });
      // A check started while the reader wrote finishes first; one that failed runs again below.
      await this.#passing?.catch(() => undefined);
      let comment: WidgetPost;
      try {
        comment = await send();
      } catch (error) {
        // The project checks visitors: pass the check once, then the pass covers the next comments.
        const required = humanCheckRequired(error);
        if (!required) throw error;
        await this.#passHumanCheck(required, key);
        comment = await send();
      }
      this.#options.onCommentPosted?.(comment);
      // Its attachments went with it: a comment refused with them can attach others.
      this.#dropAttachments(key);
      if (comment.status === "removed") {
        // Refused: the text stays in the box so the reader can change it.
        this.#errors.set(key, this.#messages.refused);
        this.#focusAfterRender = `error:${key}`;
      } else {
        this.#drafts.delete(key);
        if (parent) this.#replyingTo = undefined;
        // The live messages can beat the reply: then the comment and its count are already in.
        const arrived = this.#find(comment.id);
        // The live copy doesn't know it's this reader's: the reply says so.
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
      this.#handleSessionError(error);
      if (error instanceof CommentsApiError && error.code === "author/restricted") {
        // Suspended or banned since the thread loaded: the comment box gives way to the notice.
        this.#restriction = error.details as WidgetPostPage["restriction"];
        this.#announce(this.#messages["author/restricted"]);
      } else if (error instanceof CommentsApiError && error.code === "post-attachments/not-found") {
        this.#dropAttachments(key);
      }
      this.#errors.set(key, commentsErrorMessage(this.#messages, codeOf(error)));
      this.#focusAfterRender = `error:${key}`;
    }
    this.#busy.delete(key);
    this.#render();
  }

  /**
   * Starts the project's human check while a signed-in reader writes, so posting doesn't wait for it
   * or for a refusal first. A check that fails here runs again when they post.
   */
  #prepareHumanCheck(key: DraftKey) {
    const mode = this.#thread?.settings.humanCheck;
    if (!mode || mode === "off" || !this.#session || this.#passing || this.#api.hasHumanPass())
      return;
    this.#passHumanCheck({ mode, action: "discussion-post" }, key).catch(() => undefined);
  }

  /**
   * Runs the human check the API asked for and exchanges its token for a pass. The frame floats
   * above the page rather than in the rendered content, so renders don't reload it. It shows only
   * when the reader needs to click (or always, when the project asks for that), then just under the
   * comment box they're posting from, with a prompt that says what it's for.
   */
  #passHumanCheck(required: HumanCheckRequiredDetails, key: DraftKey): Promise<void> {
    this.#postCheckKey = key;
    this.#passing ??= (async () => {
      let floating: ReturnType<typeof floatHumanCheckFrame> | undefined;
      const show = () => {
        if (this.#postCheckShown) return;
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
          this.#render();
        }
      }
    })();
    return this.#passing;
  }

  async #saveEdit(comment: WidgetPost) {
    const key: DraftKey = `edit:${comment.id}`;
    const body = (this.#drafts.get(key) ?? "").trim();
    if (!body || this.#busy.has(key)) return;
    this.#busy.add(key);
    this.#errors.delete(key);
    this.#announce("");
    this.#render();
    try {
      const updated = await this.#api.editComment(comment.id, body);
      Object.assign(comment, { ...updated, replies: comment.replies });
      this.#drafts.delete(key);
      this.#editing = undefined;
      this.#focusAfterRender = `comment:${comment.id}`;
      this.#announce(this.#messages.updated);
    } catch (error) {
      this.#handleSessionError(error);
      // A refused edit keeps the draft open, so the reader can change it.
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
    this.#render();
  }

  async #delete(comment: WidgetPost) {
    const key = `delete:${comment.id}`;
    this.#busy.add(key);
    this.#render();
    try {
      await this.#api.deleteComment(comment.id);
      // A live removal can beat the reply, with the thread's new count: then it's counted already.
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
      this.#handleSessionError(error);
      this.#errors.set(
        `comment:${comment.id}`,
        commentsErrorMessage(this.#messages, codeOf(error)),
      );
    }
    this.#busy.delete(key);
    this.#render();
  }

  async #toggleLike(comment: WidgetPost) {
    if (!this.#session) return void this.#requestSignIn();
    const key = `like:${comment.id}`;
    if (this.#busy.has(key)) return;
    this.#busy.add(key);
    let failed = false;
    try {
      const result = await this.#api.setLike(comment.id, !comment.liked);
      comment.likes = result.likes;
      comment.liked = result.liked;
    } catch (error) {
      failed = true;
      this.#handleSessionError(error);
      this.#errors.set(
        `comment:${comment.id}`,
        commentsErrorMessage(this.#messages, codeOf(error)),
      );
    }
    this.#busy.delete(key);
    if (!failed && !this.#destroyed && this.#patchLikeButton(comment)) return;
    this.#focusAfterRender = `like:${comment.id}`;
    this.#render();
  }

  #patchLikeButton(comment: WidgetPost): boolean {
    const selector = `[data-cl-focus="${CSS.escape(`like:${comment.id}`)}"]`;
    const likeButton = this.#body.querySelector<HTMLButtonElement>(selector);
    if (!likeButton) return false;
    const m = this.#messages;
    const count = comment.likes > 0 ? formatCommentsMessage(m.likes, { count: comment.likes }) : "";
    likeButton.setAttribute("aria-label", count ? `${m.like} · ${count}` : m.like);
    likeButton.setAttribute("aria-pressed", String(comment.liked));
    const icon = likeButton.firstElementChild;
    if (icon) likeButton.replaceChildren(icon, ...(count ? [count] : []));
    return true;
  }

  async #report(comment: WidgetPost) {
    const key: DraftKey = `report:${comment.id}`;
    if (this.#busy.has(key)) return;
    this.#busy.add(key);
    this.#render();
    try {
      await this.#api.reportComment(comment.id, this.#drafts.get(key)?.trim() || undefined);
      this.#drafts.delete(key);
      this.#reporting = undefined;
      this.#focusAfterRender = `comment:${comment.id}`;
      this.#announce(this.#messages.reported);
    } catch (error) {
      this.#handleSessionError(error);
      this.#errors.set(key, commentsErrorMessage(this.#messages, codeOf(error)));
    }
    this.#busy.delete(key);
    this.#render();
  }

  // ------ The commenter's account

  async #downloadData() {
    this.#busy.add("account");
    this.#render();
    try {
      const data = await this.#api.exportMe();
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
      );
      const link = el("a", { href: url, download: "calmlens-comments-data.json", hidden: true });
      this.#root.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      this.#handleSessionError(error);
      this.#errors.set("account", commentsErrorMessage(this.#messages, codeOf(error)));
    }
    this.#busy.delete("account");
    this.#render();
  }

  async #deleteAccount() {
    this.#busy.add("account");
    this.#render();
    try {
      await this.#api.deleteMe();
      this.#confirmingAccountDelete = false;
      this.#stayOut();
      this.#setSession(undefined);
      this.#announce(this.#messages.accountDeleted);
      await this.#reload();
    } catch (error) {
      this.#handleSessionError(error);
      this.#errors.set("account", commentsErrorMessage(this.#messages, codeOf(error)));
    }
    this.#busy.delete("account");
    this.#render();
  }

  // ------ A comment's pictures and videos

  /** Each comment box's attachments: the bundle they upload into and their upload queue. */
  #attachments = new Map<
    DraftKey,
    {
      bundleId: string;
      limit: number;
      controller: UploadController<File>;
      items: readonly UploadItem<File>[];
    }
  >();

  /** The comment box's attachments, starting its bundle with the first files. */
  async #attachmentsFor(key: DraftKey) {
    const existing = this.#attachments.get(key);
    if (existing) return existing;
    const started = await this.#api.startAttachments();
    const { createAttachmentQueue } = await import("./Uploads");
    const controller = createAttachmentQueue(this.#options, started);
    const attachments = {
      bundleId: started.bundleId,
      limit: started.tokens.length,
      controller,
      items: [] as readonly UploadItem<File>[],
    };
    this.#attachments.set(key, attachments);
    controller.subscribe((snapshot) => {
      const changed =
        snapshot.items.length !== attachments.items.length ||
        snapshot.items.some((item, index) => item.stage !== attachments.items[index]?.stage);
      attachments.items = snapshot.items;
      if (changed && this.#attachments.get(key) === attachments) this.#render();
    });
    return attachments;
  }

  async #attach(key: DraftKey, files: File[]) {
    this.#errors.delete(key);
    this.#busy.add(`attach:${key}`);
    this.#render();
    try {
      const attachments = await this.#attachmentsFor(key);
      const room = attachments.limit - attachments.items.length;
      if (files.length > room) {
        this.#errors.set(key, commentsErrorMessage(this.#messages, "post-attachments/too-many"));
      }
      attachments.controller.addFiles(files.slice(0, Math.max(0, room)));
    } catch (error) {
      this.#handleSessionError(error);
      this.#errors.set(key, commentsErrorMessage(this.#messages, codeOf(error)));
    }
    this.#busy.delete(`attach:${key}`);
    this.#render();
  }

  /**
   * Waits for the comment box's attachments to finish uploading, returning their bundle's ID, or
   * nothing when none uploaded.
   */
  async #uploadedAttachments(key: DraftKey): Promise<string | undefined> {
    const attachments = this.#attachments.get(key);
    if (!attachments) return undefined;
    const settled = (items: readonly UploadItem<File>[]) =>
      items.every((item) => item.stage === "complete" || item.stage === "failed");
    if (!settled(attachments.items)) {
      await new Promise<void>((resolve) => {
        const stop = attachments.controller.subscribe((snapshot) => {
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
    const attachments = this.#attachments.get(key);
    if (!attachments) return;
    this.#attachments.delete(key);
    attachments.controller.clear();
  }

  /** A comment's pictures and videos, each opening at full size. */
  #renderAttachments(comment: WidgetPost) {
    const m = this.#messages;
    return el(
      "div",
      { "data-cl-part": "comment-attachments" },
      comment.attachments.map((attachment) =>
        attachment.type === "video"
          ? el("video", {
              "data-cl-part": "comment-attachment",
              src: attachment.url,
              poster: attachment.previewUrl,
              controls: true,
              preload: "metadata",
              "aria-label": m.attachmentVideo,
              "data-cl-asset-id": attachment.assetId,
              "data-testid": `comment.${comment.id}.attachment.${attachment.assetId}`,
            })
          : el(
              "a",
              {
                "data-cl-part": "comment-attachment",
                href: attachment.url,
                target: "_blank",
                rel: "noopener noreferrer",
                "data-cl-asset-id": attachment.assetId,
                "data-testid": `comment.${comment.id}.attachment.${attachment.assetId}`,
              },
              [
                el("img", {
                  src: attachment.previewUrl,
                  alt: m.attachmentImage,
                  loading: "lazy",
                  referrerpolicy: "no-referrer",
                }),
              ],
            ),
      ),
    );
  }

  // ------ The commenter's picture

  /** The picture's upload queue, kept across renders so an upload in progress isn't lost. */
  #avatarUploads?: { uploaderId: string; controller: UploadController<File> };
  #avatarUploading = false;
  #avatarPoll?: ReturnType<typeof setTimeout>;

  /** The signed-in author's profile changed. */
  #updateAuthor(author: WidgetAuthor) {
    if (!this.#session) return;
    this.#session = { ...this.#session, author };
    writeAuthorSession(this.#options.project, this.#session);
    this.#notifySessionChange(author);
  }

  async #changeAvatar(change: () => Promise<WidgetAuthor>, announcement?: string) {
    this.#busy.add("avatar");
    this.#errors.delete("avatar");
    this.#render();
    try {
      this.#updateAuthor(await change());
      if (announcement) this.#announce(announcement);
      this.#watchAvatar();
    } catch (error) {
      this.#handleSessionError(error);
      this.#errors.set("avatar", commentsErrorMessage(this.#messages, codeOf(error)));
    }
    this.#busy.delete("avatar");
    this.#render();
  }

  /** Checks a picture that's being moderated again, until it's allowed or blocked. */
  #watchAvatar(attempt = 0) {
    clearTimeout(this.#avatarPoll);
    if (this.#destroyed || attempt >= 40) return;
    if (this.#session?.author.avatar?.status !== "pending") return;
    this.#avatarPoll = setTimeout(async () => {
      try {
        this.#updateAuthor(await this.#api.getMe());
      } catch (error) {
        this.#handleSessionError(error);
        return;
      }
      this.#render();
      this.#watchAvatar(attempt + 1);
    }, 2000);
  }

  /** The picture's upload queue for this uploader; the upload code loads on the first picture. */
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
        this.#render();
      },
      onFailed: (item) => {
        settled();
        this.#errors.set("avatar", commentsErrorMessage(this.#messages, item.errorCode));
        this.#render();
      },
    });
    this.#avatarUploads = { uploaderId, controller };
    return controller;
  }

  async #uploadAvatar(uploaderId: string, file: File) {
    this.#avatarUploading = true;
    this.#busy.add("avatar");
    this.#errors.delete("avatar");
    this.#focusAfterRender = "avatar-change";
    this.#render();
    try {
      const controller = await this.#avatarController(uploaderId);
      controller.clear();
      controller.addFiles([file]);
    } catch (error) {
      this.#avatarUploading = false;
      this.#busy.delete("avatar");
      this.#errors.set("avatar", commentsErrorMessage(this.#messages, codeOf(error)));
      this.#render();
    }
  }

  /** The picture row at the top of the account menu: the picture, Change picture and Remove. */
  #renderAvatarSettings(author: WidgetAuthor) {
    const uploaderId = this.#thread?.settings.avatarUploaderId;
    if (!uploaderId) return null;
    const m = this.#messages;
    const status = author.avatar?.status;
    const busy = this.#busy.has("avatar");
    const input = el("input", { type: "file", accept: "image/*", hidden: true, tabindex: -1 });
    input.addEventListener("change", () => {
      const file = input.files?.[0];
      if (file) void this.#uploadAvatar(uploaderId, file);
    });
    const note = this.#avatarUploading
      ? m.avatarUploading
      : status === "pending"
        ? m.avatarPending
        : status === "blocked" && !this.#errors.has("avatar")
          ? m.avatarBlocked
          : null;
    return el(
      "div",
      { "data-cl-part": "comments-avatar-settings", role: "group", "aria-label": m.avatar },
      [
        el("span", { "data-cl-part": "composer-thumbnail" }, [
          this.#renderAvatar({ name: author.name, avatarUrl: author.avatar?.url ?? null }),
          busy && createSpinner(this.#options.icons),
        ]),
        el("div", { "data-cl-part": "comments-avatar-controls" }, [
          el("div", { "data-cl-part": "comments-buttons" }, [
            button(m.avatarChange, () => input.click(), {
              disabled: busy,
              "data-cl-focus": "avatar-change",
            }),
            author.avatar &&
              button(
                m.avatarRemove,
                () => void this.#changeAvatar(() => this.#api.deleteAvatar()),
                {
                  disabled: busy,
                  "data-cl-focus": "avatar-remove",
                },
              ),
          ]),
          note &&
            el(
              "p",
              {
                "data-cl-part": this.#avatarUploading ? "sr" : "comments-avatar-note",
                role: "status",
              },
              [note],
            ),
          this.#renderError("avatar"),
        ]),
        input,
      ],
    );
  }

  // ------ Rendering

  #announce(text: string) {
    // Emptied first, so the same message is announced again.
    this.#announcer.textContent = "";
    clearTimeout(this.#announcing);
    this.#announcing = setTimeout(() => {
      this.#announcer.textContent = text;
      // Once read, it goes, so it never stands beside a later error as if it were current.
      this.#announcing = setTimeout(() => {
        this.#announcer.textContent = "";
      }, ANNOUNCEMENT_MS);
    }, 50);
  }

  #render() {
    if (this.#destroyed) return;
    const active = this.#root.ownerDocument.activeElement as HTMLElement | null;
    const focusKey =
      this.#focusAfterRender ??
      (active && this.#content.contains(active) ? active.dataset.clFocus : undefined);
    const selection =
      active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement
        ? [active.selectionStart, active.selectionEnd]
        : undefined;
    this.#focusAfterRender = undefined;

    const m = this.#messages;
    const lang = this.#root.closest("[lang]")?.getAttribute("lang") || undefined;
    this.#root.dataset.clState = this.#state;
    this.#root.setAttribute("aria-busy", String(this.#state === "loading"));
    const reserved =
      this.#state === "loading" && !this.#comments.length ? this.#reserved : undefined;
    if (reserved) {
      this.#content.dataset.clReserved = "";
      this.#content.style.setProperty("--calmlens-comments-reserved", `${reserved}px`);
    } else {
      delete this.#content.dataset.clReserved;
      this.#content.style.removeProperty("--calmlens-comments-reserved");
    }
    this.#heading.textContent = this.#headingText();
    const showSort =
      (this.#state === "loaded" || this.#state === "loading") && this.#comments.length > 0;
    // Leave the native picker connected while its request settles, including during focus changes.
    if (showSort) {
      if (!this.#sortLabel.parentNode) this.#headerControls.prepend(this.#sortLabel);
      if (this.#sortSelect.value !== this.#sort) this.#sortSelect.value = this.#sort;
    } else {
      this.#sortLabel.remove();
    }

    const children: Child[] = [];
    if (this.#state === "disabled") {
      this.#headerAccount.replaceChildren();
      children.push(el("p", { "data-cl-part": "comments-notice" }, [m.disabled]));
    } else if (this.#state === "error") {
      this.#headerAccount.replaceChildren();
      children.push(
        el("div", { "data-cl-part": "comments-notice", role: "alert" }, [
          el("p", {}, [m.loadFailed]),
          button(m.retry, () => void this.#reload(), {
            ...widgetButton("outline"),
            "data-cl-focus": "retry",
          }),
        ]),
      );
    } else if (this.#state === "loading" && !this.#comments.length) {
      this.#headerAccount.replaceChildren();
      children.push(this.#renderSkeleton());
    } else {
      const account = this.#renderAccount();
      this.#headerAccount.replaceChildren(...(account.header ? [account.header] : []));
      if (account.body) children.push(...account.body);
      if (this.#thread?.status === "closed") {
        children.push(el("p", { "data-cl-part": "comments-notice" }, [m.closed]));
      } else if (this.#session && this.#restriction) {
        // A suspension says when it ends; a ban doesn't end.
        const until = this.#restriction.until;
        children.push(
          el("p", { "data-cl-part": "comments-notice" }, [
            until === null
              ? m["author/restricted"]
              : formatCommentsMessage(m.restrictedUntil, {
                  until: formatTime(new Date(until), lang),
                }),
          ]),
        );
      } else if (this.#session) {
        children.push(this.#renderComposer("root"));
      }
      if (this.#comments.length) {
        children.push(this.#renderList(this.#comments, 0, lang));
      } else if (this.#thread?.status !== "closed" && this.#session && !this.#restriction) {
        children.push(el("p", { "data-cl-part": "comments-empty" }, [m.empty]));
      }
      if (this.#nextCursor) {
        // The next page's place, while it loads.
        if (this.#busy.has("more")) children.push(skeletonComment(2));
        children.push(
          el("div", { "data-cl-part": "comments-more" }, [
            button(m.loadMore, () => void this.#loadMore(), {
              ...widgetButton("outline"),
              "data-cl-focus": "more",
              disabled: this.#busy.has("more"),
            }),
            this.#renderError("more"),
          ]),
        );
      }
      if (this.#thread?.settings.branding) {
        children.push(this.#renderBranding(m.poweredBy));
      }
    }
    this.#body.replaceChildren(
      ...children.filter((child): child is Node | string => Boolean(child)),
    );

    if (focusKey) {
      const target = this.#content.querySelector<HTMLElement>(
        `[data-cl-focus="${CSS.escape(focusKey)}"]`,
      );
      if (target && target !== this.#root.ownerDocument.activeElement) {
        target.focus({ preventScroll: !this.#isFocusMove(focusKey) });
        if (
          selection &&
          (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) &&
          selection[0] !== null
        ) {
          try {
            target.setSelectionRange(selection[0], selection[1] ?? selection[0]);
          } catch {
            // Inputs such as email don't have a selection.
          }
        }
      }
    }
    if (this.#signIn.step === "email") {
      const container = this.#content.querySelector<HTMLElement>(
        '[data-cl-part="comments-human-check-slot"]',
      );
      // One check per sign-in, placed in each render's form (each move reloads it).
      if (container) {
        this.#humanCheck ??= renderHumanCheck({
          cdnBaseUrl: this.#options.cdnBaseUrl,
          theme: this.#root.dataset.clScheme === "dark" ? "dark" : "light",
          title: this.#messages.humanCheck,
        });
        container.append(this.#humanCheck.frame);
      }
    }
  }

  /**
   * The thread as it loads, in the loaded widget's layout: the comment box when the reader is
   * signed in, and a comment. One status names it for assistive tech.
   */
  #renderSkeleton() {
    return el(
      "div",
      {
        "data-cl-part": "comments-skeleton",
        role: "status",
        "aria-label": this.#messages.loading,
      },
      [
        el("span", { "data-cl-part": "sr" }, [this.#messages.loading]),
        this.#session &&
          el("div", { "data-cl-part": "composer-box", "aria-hidden": "true" }, [
            el("span", { "data-cl-part": "comments-input", "data-cl-skeleton": true }),
            el("div", { "data-cl-part": "composer-footer" }, [
              el("span", { ...widgetButtonAttrs(), "data-cl-skeleton": true }, [" "]),
            ]),
          ]),
        // One comment: between an empty thread's height and a short one's, so either moves little.
        el("div", { "data-cl-part": "comments-list", "aria-hidden": "true" }, [skeletonComment(1)]),
      ],
    );
  }

  /** Whether focusing `key` moves the reader somewhere new (scrolling it into view). */
  #isFocusMove(key: string) {
    return key.startsWith("comment:") || key.startsWith("error:") || key === "heading";
  }

  // Reserve the idle label's width while the request is pending.
  #submit(label: string, busy: boolean, pending = label) {
    return el(
      "button",
      {
        ...widgetButton("primary", { type: "submit" }),
        disabled: busy,
        "aria-busy": busy ? "true" : undefined,
        "aria-label": busy ? pending : undefined,
      },
      [
        busy ? el("span", { "aria-hidden": "true" }, [label]) : label,
        busy && createSpinner(this.#options.icons),
      ],
    );
  }

  #renderAccount(): { header?: Child; body?: Child[] } {
    const m = this.#messages;
    const signIn = this.#thread?.settings.signIn ?? { sso: true, email: true };
    if (this.#session) {
      const author = this.#session.author;
      const confirming = this.#confirmingAccountDelete;
      const busy = this.#busy.has("account");
      const open = this.#accountOpen;
      const signedInLabel = formatCommentsMessage(m.signedInAs, { name: author.name });
      // A disclosure button and a panel that drops down over the thread, rather than a menu:
      // the panel holds the picture row and a confirmation as well as actions.
      const toggle = el(
        "button",
        {
          type: "button",
          "data-cl-part": "comments-account-toggle",
          "aria-expanded": open ? "true" : "false",
          "aria-controls": this.#ids.accountMenu,
          "aria-label": m.account,
          title: signedInLabel,
          "data-cl-focus": "account",
        },
        [
          this.#renderAvatar({ name: author.name, avatarUrl: author.avatar?.url ?? null }),
          el("span", { "data-cl-part": "comments-signed-in", "aria-hidden": "true" }, [
            author.name,
          ]),
          el("span", { "data-cl-part": "sr" }, [signedInLabel]),
          el("span", { "data-cl-part": "sr" }, [m.account]),
        ],
      );
      toggle.addEventListener("click", () => {
        if (this.#accountOpen) this.#closeAccountMenu(true);
        else {
          this.#accountOpen = true;
          if (this.#toggleAccountPanel(false)) return;
          this.#focusAfterRender = "account";
          this.#render();
        }
      });
      const menu = el("div", { "data-cl-part": "comments-account-menu" }, [
        toggle,
        el(
          "div",
          {
            "data-cl-part": "comments-account-actions",
            id: this.#ids.accountMenu,
            hidden: !open,
          },
          [
            this.#renderAvatarSettings(author),
            this.#thread?.settings.avatarUploaderId &&
              el("hr", { "data-cl-part": "comments-separator" }),
            button(m.downloadData, () => void this.#downloadData(), {
              disabled: busy,
              "data-cl-focus": "download",
            }),
            confirming
              ? el(
                  "div",
                  {
                    "data-cl-part": "comments-confirm",
                    role: "group",
                    "aria-label": m.deleteAccount,
                  },
                  [
                    el("p", {}, [
                      isSsoSession(this.#session)
                        ? m.deleteAccountConfirmSso
                        : m.deleteAccountConfirm,
                    ]),
                    button(m.deleteAccount, () => void this.#deleteAccount(), {
                      "data-cl-tone": "danger",
                      "data-cl-focus": "delete-account-confirm",
                      disabled: busy,
                    }),
                    button(m.cancel, () => {
                      this.#confirmingAccountDelete = false;
                      this.#focusAfterRender = "delete-account";
                      this.#render();
                    }),
                  ],
                )
              : button(
                  m.deleteAccount,
                  () => {
                    this.#confirmingAccountDelete = true;
                    this.#focusAfterRender = "delete-account-confirm";
                    this.#render();
                  },
                  { "data-cl-tone": "danger", "data-cl-focus": "delete-account" },
                ),
            button(m.signOut, () => this.#signOut(), { "data-cl-focus": "sign-out" }),
            this.#renderError("account"),
          ],
        ),
      ]);
      return {
        header: el("div", { "data-cl-part": "comments-account" }, [menu]),
      };
    }
    const busy = this.#busy.has("sign-in");
    if (this.#signIn.step === "email") {
      const form = el("form", { "data-cl-part": "comments-sign-in", novalidate: true }, [
        el("label", { "data-cl-part": "comments-field" }, [
          el("span", {}, [m.emailLabel]),
          el("input", {
            type: "email",
            name: "email",
            autocomplete: "email",
            required: true,
            maxlength: 320,
            "data-cl-focus": "email",
          }),
        ]),
        el("div", { "data-cl-part": "comments-human-check-slot" }),
        el("div", { "data-cl-part": "comments-buttons" }, [
          this.#submit(m.sendCode, busy),
          button(m.cancel, () => this.#cancelSignIn(), widgetButton("outline")),
        ]),
        this.#renderError("sign-in"),
      ]);
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        const email = (form.elements.namedItem("email") as HTMLInputElement).value.trim();
        if (email) void this.#sendCode(email);
      });
      return { body: [form] };
    }
    if (this.#signIn.step === "code") {
      const { email } = this.#signIn;
      const form = el("form", { "data-cl-part": "comments-sign-in", novalidate: true }, [
        el("p", {}, [formatCommentsMessage(m.codeSent, { email })]),
        el("label", { "data-cl-part": "comments-field" }, [
          el("span", {}, [m.codeLabel]),
          el("input", {
            type: "text",
            name: "code",
            inputmode: "numeric",
            autocomplete: "one-time-code",
            pattern: "\\d{6}",
            maxlength: 6,
            required: true,
            "data-cl-focus": "code",
          }),
        ]),
        el("label", { "data-cl-part": "comments-field" }, [
          el("span", {}, [m.nameLabel]),
          el("input", {
            type: "text",
            name: "name",
            autocomplete: "nickname",
            maxlength: AUTHOR_NAME_MAX_LENGTH,
          }),
        ]),
        el("div", { "data-cl-part": "comments-buttons" }, [
          this.#submit(m.verify, busy),
          button(m.cancel, () => this.#cancelSignIn(), widgetButton("outline")),
        ]),
        this.#renderError("sign-in"),
      ]);
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        const field = (name: string) =>
          (form.elements.namedItem(name) as HTMLInputElement).value.trim();
        if (field("code")) void this.#verifyCode(email, field("code"), field("name"));
      });
      return { body: [form] };
    }
    if (this.#thread?.status === "closed") return {};
    const canSignIn =
      signIn.email || (signIn.sso && (this.#options.getToken || this.#options.onSignInRequest));
    const body: Child[] = [];
    const signInError = this.#renderError("sign-in");
    if (signInError) body.push(signInError);
    if (!canSignIn || !this.#comments.length) {
      body.push(el("p", { "data-cl-part": "comments-empty" }, [m.signInPrompt]));
    }
    return {
      header: canSignIn
        ? el("div", { "data-cl-part": "comments-account" }, [
            button(m.signIn, () => void this.#requestSignIn(), {
              ...widgetButton(),
              "data-cl-focus": "sign-in",
            }),
          ])
        : undefined,
      body,
    };
  }

  #renderBranding(poweredBy: string) {
    const index = poweredBy.indexOf("CalmLens");
    if (index === -1) {
      return el("p", { "data-cl-part": "comments-branding" }, [
        el("a", { href: COMMENTS_BRANDING_URL, target: "_blank", rel: "noopener" }, [poweredBy]),
      ]);
    }
    const before = poweredBy.slice(0, index).trimEnd();
    const after = poweredBy.slice(index + "CalmLens".length).trimStart();
    return el("p", { "data-cl-part": "comments-branding" }, [
      el(
        "a",
        {
          href: COMMENTS_BRANDING_URL,
          target: "_blank",
          rel: "noopener",
          "aria-label": poweredBy,
        },
        [
          before && el("span", { "aria-hidden": "true" }, [before]),
          createBrandLogo("brand-logo"),
          after && el("span", { "aria-hidden": "true" }, [after]),
        ],
      ),
    ]);
  }

  #accountOpen = false;

  #cancelSignIn() {
    this.#signIn = { step: "idle" };
    this.#humanCheck?.remove();
    this.#humanCheck = undefined;
    this.#errors.delete("sign-in");
    this.#focusAfterRender = "sign-in";
    this.#render();
  }

  /** The author's picture, or their initial when they have none or it doesn't load. */
  #renderAvatar(author: { name: string; avatarUrl: string | null }) {
    const initial = () =>
      el("span", { "data-cl-part": "comments-avatar", "aria-hidden": "true" }, [
        [...author.name.trim()][0]?.toUpperCase() ?? "?",
      ]);
    if (!author.avatarUrl) return initial();
    const image = el("img", {
      "data-cl-part": "comments-avatar",
      src: author.avatarUrl,
      alt: "",
      width: 32,
      height: 32,
      loading: "lazy",
      referrerpolicy: "no-referrer",
    });
    image.addEventListener("error", () => image.replaceWith(initial()), { once: true });
    return image;
  }

  #renderError(key: string) {
    const message = this.#errors.get(key);
    return message
      ? el(
          "p",
          {
            "data-cl-part": "comments-error",
            role: "alert",
            tabindex: -1,
            "data-cl-focus": `error:${key}`,
          },
          [message],
        )
      : null;
  }

  #renderComposer(key: DraftKey, parent?: WidgetPost) {
    const m = this.#messages;
    const busy = this.#busy.has(key);
    const label = parent
      ? formatCommentsMessage(m.replyTo, { name: parent.author.name })
      : m.composerLabel;
    const attachmentsEnabled = Boolean(
      this.#thread?.settings.attachmentUploaderId && this.#session,
    );
    const items = this.#attachments.get(key)?.items ?? [];

    return renderComposerView({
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
            focusKey: `attach:${key}`,
            onAddFiles: (files) => {
              void this.#attach(key, files);
            },
            onRemove: (itemKey) => {
              const bundle = this.#attachments.get(key);
              bundle?.controller.remove(itemKey);
              if (bundle && !bundle.items.length) this.#dropAttachments(key);
              this.#focusAfterRender = `attach:${key}`;
            },
          }
        : undefined,
      // The post check, when the reader has it to answer: its frame floats over the space.
      afterError:
        this.#postCheckShown &&
        this.#postCheckKey === key &&
        el("div", { "data-cl-part": "comments-human-check-prompt" }, [
          el("p", {}, [m.humanCheckPrompt]),
          el("div", { "data-cl-part": "comments-human-check-space", "aria-hidden": "true" }),
        ]),
      onInput: (nextValue) => {
        this.#drafts.set(key, nextValue);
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
    });
  }

  /** Ctrl or ⌘ + Enter sends a form; Escape closes a reply, edit or report form. */
  #formKeys(form: HTMLFormElement, field: HTMLElement, comment?: WidgetPost) {
    field.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        form.requestSubmit();
      } else if (event.key === "Escape" && comment) {
        event.preventDefault();
        this.#closeForms(comment);
      }
    });
  }

  #closeForms(comment: WidgetPost) {
    const action =
      this.#replyingTo === comment.id ? "reply" : this.#editing === comment.id ? "edit" : "report";
    this.#replyingTo = this.#editing = this.#reporting = undefined;
    this.#focusAfterRender = `${action}-button:${comment.id}`;
    this.#render();
  }

  #renderList(comments: WidgetPost[], depth: number, lang: string | undefined) {
    return el(
      "ol",
      { "data-cl-part": "comments-list", "data-cl-depth": depth },
      comments.map((comment) => this.#renderComment(comment, lang)),
    );
  }

  #renderComment(comment: WidgetPost, lang: string | undefined): HTMLLIElement {
    const m = this.#messages;
    const authorId = nextId("author");
    const placeholder = comment.body === null;
    const signedIn = Boolean(this.#session);
    // A suspended or banned reader can't reply.
    const open = this.#thread?.status !== "closed" && !(signedIn && this.#restriction);
    const editing = this.#editing === comment.id && comment.own;
    const time = new Date(comment.createdAt);
    const article = el(
      "article",
      {
        "data-cl-part": "comment",
        "aria-labelledby": authorId,
        "data-cl-status": comment.status,
        "data-cl-own": comment.own,
        "data-cl-featured": comment.featured,
        tabindex: -1,
        "data-cl-focus": `comment:${comment.id}`,
        "data-cl-comment-id": comment.id,
      },
      [
        el("header", { "data-cl-part": "comment-header" }, [
          !placeholder && this.#renderAvatar(comment.author),
          el("span", { "data-cl-part": "comment-author", id: authorId }, [
            placeholder
              ? comment.status === "deleted"
                ? m.deletedPlaceholder
                : m.removedPlaceholder
              : comment.author.name,
          ]),
          !placeholder &&
            el("time", { "data-cl-part": "comment-time", datetime: time.toISOString() }, [
              formatTime(time, lang),
            ]),
          comment.editedAt !== null &&
            !placeholder &&
            el("span", { "data-cl-part": "comment-edited" }, [m.edited]),
          comment.featured && el("span", { "data-cl-part": "comment-badge" }, [m.featured]),
        ]),
      ],
    );
    if (editing) {
      article.append(this.#renderEdit(comment));
    } else if (!placeholder) {
      article.append(el("p", { "data-cl-part": "comment-body" }, [comment.body]));
      if (comment.attachments?.length) article.append(this.#renderAttachments(comment));
    }
    if (comment.own && comment.status === "pending") {
      article.append(el("p", { "data-cl-part": "comment-note" }, [m.pendingNote]));
    } else if (comment.own && comment.status === "limited") {
      article.append(el("p", { "data-cl-part": "comment-note" }, [m.limitedNote]));
    }

    if (!placeholder && !editing) {
      const actions = el("div", { "data-cl-part": "comment-actions" });
      if (this.#thread?.settings.reactions) {
        const count =
          comment.likes > 0 ? formatCommentsMessage(m.likes, { count: comment.likes }) : "";
        const like = button(
          createIcon("like", this.#options.icons),
          () => void this.#toggleLike(comment),
          {
            "aria-label": count ? `${m.like} · ${count}` : m.like,
            "aria-pressed": String(comment.liked),
            "data-cl-focus": `like:${comment.id}`,
            disabled: comment.own,
          },
        );
        if (count) like.append(count);
        actions.append(like);
      }
      if (open && comment.depth < POST_MAX_DEPTH && isVisible(comment)) {
        actions.append(
          button(
            m.reply,
            () => {
              if (!signedIn) return void this.#requestSignIn();
              this.#replyingTo = comment.id;
              this.#editing = this.#reporting = undefined;
              this.#focusAfterRender = `reply:${comment.id}`;
              this.#render();
            },
            {
              "aria-expanded": String(this.#replyingTo === comment.id),
              "data-cl-focus": `reply-button:${comment.id}`,
            },
          ),
        );
      }
      if (comment.own) {
        actions.append(
          button(
            m.edit,
            () => {
              this.#editing = comment.id;
              this.#replyingTo = this.#reporting = undefined;
              this.#drafts.set(`edit:${comment.id}`, comment.body ?? "");
              this.#focusAfterRender = `edit:${comment.id}`;
              this.#render();
            },
            { "data-cl-focus": `edit-button:${comment.id}` },
          ),
        );
        if (this.#confirmingDelete === comment.id) {
          actions.append(
            el(
              "span",
              { "data-cl-part": "comments-confirm", role: "group", "aria-label": m.delete },
              [
                el("span", {}, [m.deleteConfirm]),
                button(m.delete, () => void this.#delete(comment), {
                  "data-cl-tone": "danger",
                  "data-cl-focus": `delete-confirm:${comment.id}`,
                  disabled: this.#busy.has(`delete:${comment.id}`),
                }),
                button(m.cancel, () => {
                  this.#confirmingDelete = undefined;
                  this.#focusAfterRender = `delete:${comment.id}`;
                  this.#render();
                }),
              ],
            ),
          );
        } else {
          actions.append(
            button(
              m.delete,
              () => {
                this.#confirmingDelete = comment.id;
                this.#focusAfterRender = `delete-confirm:${comment.id}`;
                this.#render();
              },
              { "data-cl-focus": `delete:${comment.id}` },
            ),
          );
        }
      } else if (isVisible(comment)) {
        actions.append(
          button(
            m.report,
            () => {
              if (!signedIn) return void this.#requestSignIn();
              this.#reporting = comment.id;
              this.#replyingTo = this.#editing = undefined;
              this.#focusAfterRender = `report:${comment.id}`;
              this.#render();
            },
            {
              "aria-expanded": String(this.#reporting === comment.id),
              "data-cl-focus": `report-button:${comment.id}`,
            },
          ),
        );
      }
      article.append(actions, this.#renderError(`comment:${comment.id}`) ?? "");
    }
    if (this.#reporting === comment.id) article.append(this.#renderReport(comment));
    if (this.#replyingTo === comment.id && signedIn) {
      article.append(this.#renderComposer(`reply:${comment.id}`, comment));
    }

    const item = el("li", { "data-cl-part": "comments-item" }, [article]);
    const replies = comment.replies ?? [];
    if (replies.length) item.append(this.#renderList(replies, comment.depth + 1, lang));
    const cursor = this.#replyCursors.get(comment.id);
    const shown = replies.filter(isVisible).length;
    const remaining = comment.replyCount - shown;
    if ((cursor === undefined && remaining > 0) || cursor) {
      const key = `replies:${comment.id}`;
      const more = button(
        remaining > 1
          ? formatCommentsMessage(m.moreReplies, { count: remaining })
          : m.moreRepliesOne,
        () => void this.#loadReplies(comment),
        { "data-cl-focus": key, disabled: this.#busy.has(key) },
      );
      more.prepend(createIcon("expand", this.#options.icons));
      item.append(
        el("div", { "data-cl-part": "comments-more-replies" }, [
          this.#busy.has(key) && skeletonComment(1),
          more,
          this.#renderError(key),
        ]),
      );
    }
    return item;
  }

  #renderEdit(comment: WidgetPost) {
    const m = this.#messages;
    const key: DraftKey = `edit:${comment.id}`;
    const busy = this.#busy.has(key);
    const textarea = el("textarea", {
      "data-cl-part": "comments-input",
      rows: 3,
      maxlength: POST_BODY_MAX_LENGTH,
      "aria-label": m.edit,
      required: true,
      "data-cl-focus": key,
    });
    textarea.value = this.#drafts.get(key) ?? comment.body ?? "";
    textarea.addEventListener("input", () => this.#drafts.set(key, textarea.value));
    const form = el("form", { "data-cl-part": "comments-composer", "aria-label": m.edit }, [
      textarea,
      el("div", { "data-cl-part": "comments-buttons" }, [
        this.#submit(m.save, busy),
        button(m.cancel, () => this.#closeForms(comment), widgetButton("outline")),
      ]),
      this.#renderError(key),
    ]);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void this.#saveEdit(comment);
    });
    this.#formKeys(form, textarea, comment);
    return form;
  }

  #renderReport(comment: WidgetPost) {
    const m = this.#messages;
    const key: DraftKey = `report:${comment.id}`;
    const textarea = el("textarea", {
      "data-cl-part": "comments-input",
      rows: 2,
      maxlength: POST_REPORT_REASON_MAX_LENGTH,
      "aria-label": m.reportReason,
      placeholder: m.reportReason,
      "data-cl-focus": key,
    });
    textarea.value = this.#drafts.get(key) ?? "";
    textarea.addEventListener("input", () => this.#drafts.set(key, textarea.value));
    const form = el("form", { "data-cl-part": "comments-composer", "aria-label": m.report }, [
      textarea,
      el("div", { "data-cl-part": "comments-buttons" }, [
        this.#submit(m.reportSend, this.#busy.has(key)),
        button(m.cancel, () => this.#closeForms(comment), widgetButton("outline")),
      ]),
      this.#renderError(key),
    ]);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void this.#report(comment);
    });
    this.#formKeys(form, textarea, comment);
    return form;
  }
}

const codeOf = (error: unknown) =>
  error instanceof CommentsApiError || error instanceof HumanCheckError ? error.code : undefined;

/** Whether the API refused the reader's session: it ended or expired. */
const isSessionError = (error: unknown) => {
  const code = codeOf(error);
  return code === "author/session-invalid" || code === "author/session-required";
};

const timeFormatters = new Map<string, Intl.DateTimeFormat>();

/** A comment's time in the page's language. */
const formatTime = (time: Date, lang: string | undefined) => {
  const key = lang ?? "";
  try {
    let formatter = timeFormatters.get(key);
    if (!formatter) {
      formatter = new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short" });
      if (timeFormatters.size >= 32) {
        const oldest = timeFormatters.keys().next().value;
        if (oldest !== undefined) timeFormatters.delete(oldest);
      }
      timeFormatters.set(key, formatter);
    }
    return formatter.format(time);
  } catch {
    return time.toISOString();
  }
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
): CommentsWidget => new CommentsWidgetView(root, options, onFirstRender);
