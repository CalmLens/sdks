// `<calmlens-comments>`: CalmLens Comments as a custom element. Like the other elements, it
// renders into the page (no shadow DOM), so `calmlens/styles.css` and your own CSS apply.

import { type AttachableWidget, createElementWidget, type ElementOptions } from "../ui/Attach";
import type { WidgetClassNames } from "../ui/ClassNames";
import type {
  CommentsApiError,
  CommentsFetch,
  DiscussionSort,
  PagePassSource,
  WidgetAuthor,
  WidgetPost,
} from "../ui/comments/Api";
import type { CommentsMessages } from "../ui/comments/Messages";
import { type CommentsInitialPage, renderCommentsPreview } from "../ui/comments/Preview";
import {
  type ClientTokenSource,
  type CommentsWidget,
  type CommentsWidgetOptions,
  createCommentsWidget,
} from "../ui/comments/Widget";
import {
  BaseElement,
  dispatchElementEvent,
  numberAttribute,
  setBooleanAttr,
  setNumberAttr,
  setStringAttr,
  upgradeProperties,
} from "../ui/ElementUtils";
import type { WidgetIcons } from "../ui/Icons";
import type { WidgetLoading } from "../ui/LazyMount";
import type { LocaleInput } from "../ui/Locale";
import type { MentionOptions } from "../ui/RichText";
import { serverRoot } from "../ui/ServerTheme";

const COMMENTS_PROPERTIES = [
  "projectId",
  "thread",
  "namespace",
  "url",
  "pageTitle",
  "token",
  "tokenUrl",
  "pagePass",
  "sort",
  "headingLevel",
  "baseUrl",
  "cdnBaseUrl",
  "live",
  "getToken",
  "icons",
  "classNames",
  "locale",
  "loading",
  "markdown",
  "mentions",
  "messages",
  "fetch",
  "WebSocket",
  "createUploadClient",
] as const;

/** The `detail` of each event `<calmlens-comments>` dispatches. */
export interface CalmLensCommentsEvents {
  /** A comment was posted, whatever its status. */
  "calmlens-comment-posted": WidgetPost;
  /** The signed-in author changed; `null` once signed out. */
  "calmlens-session-change": WidgetAuthor | null;
  /** The thread's comment count changed. */
  "calmlens-count-change": number;
  /** The thread couldn't load; `detail` is the error, with its `code`. */
  "calmlens-load-error": CommentsApiError;
  /** The reader pressed Sign in on a project whose readers sign in through your page. */
  "calmlens-sign-in-request": undefined;
}

/**
 * `<calmlens-comments project-id="proj_…" thread="article-1842">` shows a page's comment thread.
 * Attributes: `project-id`, `thread`, `namespace`, `url` and `page-title` (the page's, for reply emails), `token` (a
 * commenter token your server signed), `sort`, `heading-level`, `base-url`, `cdn-base-url` and `no-live`.
 * Set the `getToken` and `messages` properties from script. It dispatches
 * `calmlens-comment-posted`, `calmlens-session-change`, `calmlens-count-change`,
 * `calmlens-load-error` and `calmlens-sign-in-request`.
 */
export class CalmLensCommentsElement extends BaseElement {
  static observedAttributes = [
    "project-id",
    "thread",
    "namespace",
    "url",
    "page-title",
    "token",
    "token-url",
    "page-pass",
    "sort",
    "heading-level",
    "base-url",
    "cdn-base-url",
    "no-live",
    "loading",
    "no-markdown",
    "locale",
  ];

  #widget?: CommentsWidget;
  #upgrading = false;
  #connected = false;
  #getToken?: ClientTokenSource;
  #pagePass?: () => string | Promise<string>;
  #icons?: WidgetIcons;
  #classNames?: WidgetClassNames;
  #locale?: LocaleInput;
  #mentions?: MentionOptions;
  #messages?: Partial<CommentsMessages>;
  #fetch?: CommentsFetch;
  #WebSocket?: typeof WebSocket;
  #createUploadClient?: CommentsWidgetOptions["createUploadClient"];

  get projectId(): string {
    return this.getAttribute("project-id") ?? "";
  }
  set projectId(value: string) {
    setStringAttr(this, "project-id", value);
  }

  get thread(): string {
    return this.getAttribute("thread") ?? "";
  }
  set thread(value: string) {
    setStringAttr(this, "thread", value);
  }

  get namespace(): string | undefined {
    return this.getAttribute("namespace") ?? undefined;
  }
  set namespace(value: string | undefined) {
    setStringAttr(this, "namespace", value);
  }

  get url(): string | undefined {
    return this.getAttribute("url") || undefined;
  }
  set url(value: string | undefined) {
    setStringAttr(this, "url", value);
  }

  get pageTitle(): string | undefined {
    return this.getAttribute("page-title") || undefined;
  }
  set pageTitle(value: string | undefined) {
    setStringAttr(this, "page-title", value);
  }

  get token(): string | null | undefined {
    if (!this.hasAttribute("token")) return undefined;
    return this.getAttribute("token") || null;
  }
  set token(value: string | null | undefined) {
    if (value === undefined) this.removeAttribute("token");
    else if (value === null) {
      if (this.getAttribute("token") !== "") this.setAttribute("token", "");
    } else setStringAttr(this, "token", value);
  }

  get tokenUrl(): string | undefined {
    return this.getAttribute("token-url") || undefined;
  }
  set tokenUrl(value: string | undefined) {
    setStringAttr(this, "token-url", value);
  }

  /** The `page-pass` attribute, or a function that gets a new pass, set from script. */
  get pagePass(): PagePassSource | undefined {
    return this.#pagePass ?? (this.getAttribute("page-pass") || undefined);
  }
  set pagePass(value: PagePassSource | undefined) {
    this.#pagePass = typeof value === "function" ? value : undefined;
    setStringAttr(this, "page-pass", typeof value === "string" ? value : undefined);
    this.#render();
  }

  get sort(): DiscussionSort | undefined {
    return (this.getAttribute("sort") || undefined) as DiscussionSort | undefined;
  }
  set sort(value: DiscussionSort | undefined) {
    setStringAttr(this, "sort", value);
  }

  get headingLevel(): 1 | 2 | 3 | 4 | 5 | 6 | undefined {
    const level = numberAttribute(this, "heading-level");
    return level && level >= 1 && level <= 6 ? (level as 1 | 2 | 3 | 4 | 5 | 6) : undefined;
  }
  set headingLevel(value: 1 | 2 | 3 | 4 | 5 | 6 | undefined) {
    setNumberAttr(this, "heading-level", value);
  }

  get baseUrl(): string | undefined {
    return this.getAttribute("base-url") || undefined;
  }
  set baseUrl(value: string | undefined) {
    setStringAttr(this, "base-url", value);
  }

  get cdnBaseUrl(): string | undefined {
    return this.getAttribute("cdn-base-url") || undefined;
  }
  set cdnBaseUrl(value: string | undefined) {
    setStringAttr(this, "cdn-base-url", value);
  }

  get live(): boolean {
    return !this.hasAttribute("no-live");
  }
  set live(value: boolean) {
    setBooleanAttr(this, "no-live", !value);
  }

  /** Returns a client token for your page's signed-in user, or nothing when signed out. */
  get getToken(): ClientTokenSource | undefined {
    return this.#getToken;
  }
  set getToken(value: ClientTokenSource | undefined) {
    this.#getToken = value;
    if (!this.#upgrading) this.#render();
  }

  /** Replaces some or all of the text the widget shows. */
  get messages(): Partial<CommentsMessages> | undefined {
    return this.#messages;
  }
  set messages(value: Partial<CommentsMessages> | undefined) {
    this.#messages = value;
    if (!this.#upgrading) this.#render();
  }
  get icons(): WidgetIcons | undefined {
    return this.#icons;
  }
  set icons(value: WidgetIcons | undefined) {
    this.#icons = value;
    if (!this.#upgrading) this.#render();
  }
  get classNames(): WidgetClassNames | undefined {
    return this.#classNames;
  }
  set classNames(value: WidgetClassNames | undefined) {
    this.#classNames = value;
    if (!this.#upgrading) this.#render();
  }
  get locale(): LocaleInput | undefined {
    return this.#locale ?? (this.getAttribute("locale") || undefined);
  }
  set locale(value: LocaleInput | undefined) {
    this.#locale = value;
    if (typeof value === "string") setStringAttr(this, "locale", value);
    else if (value === undefined) this.removeAttribute("locale");
    if (!this.#upgrading) this.#render();
  }
  get loading(): WidgetLoading {
    return this.getAttribute("loading") === "lazy" ? "lazy" : "eager";
  }
  set loading(value: WidgetLoading | undefined) {
    setStringAttr(this, "loading", value === "lazy" ? "lazy" : undefined);
  }
  get markdown(): boolean {
    return !this.hasAttribute("no-markdown");
  }
  set markdown(value: boolean) {
    setBooleanAttr(this, "no-markdown", !value);
  }
  get mentions(): MentionOptions | undefined {
    return this.#mentions;
  }
  set mentions(value: MentionOptions | undefined) {
    this.#mentions = value;
    if (!this.#upgrading) this.#render();
  }

  /** The `fetch` the widget calls, such as a test's. */
  get fetch(): CommentsFetch | undefined {
    return this.#fetch;
  }
  set fetch(value: CommentsFetch | undefined) {
    this.#fetch = value;
    if (!this.#upgrading) this.#render();
  }

  /** The `WebSocket` the live updates use, such as a test's. */
  get WebSocket(): typeof WebSocket | undefined {
    return this.#WebSocket;
  }
  set WebSocket(value: typeof WebSocket | undefined) {
    this.#WebSocket = value;
    if (!this.#upgrading) this.#render();
  }

  /**
   * Creates the client the commenter's picture uploads through, such as a test's
   * `MockCalmLensAppClient`.
   */
  get createUploadClient(): CommentsWidgetOptions["createUploadClient"] {
    return this.#createUploadClient;
  }
  set createUploadClient(value: CommentsWidgetOptions["createUploadClient"]) {
    this.#createUploadClient = value;
    if (!this.#upgrading) this.#render();
  }

  /** Reloads the comment thread from the API. */
  reload(): void {
    this.#widget?.reload();
  }

  connectedCallback() {
    this.#upgrading = true;
    try {
      upgradeProperties(this, COMMENTS_PROPERTIES);
    } finally {
      this.#upgrading = false;
    }
    this.#connected = true;
    this.#render();
  }

  attributeChangedCallback() {
    if (this.#connected && !this.#upgrading) this.#render();
  }

  disconnectedCallback() {
    this.#connected = false;
    this.#widget?.destroy();
    this.#widget = undefined;
  }

  #emit<K extends keyof CalmLensCommentsEvents>(type: K, detail: CalmLensCommentsEvents[K]) {
    dispatchElementEvent(this, type, detail);
  }

  #render() {
    const projectId = this.getAttribute("project-id");
    const thread = this.getAttribute("thread");
    if (!this.#connected || !this.isConnected || !projectId || !thread) return;
    const attribute = (name: string) => this.getAttribute(name) || undefined;
    const options: CommentsWidgetOptions = {
      projectId,
      thread,
      namespace: this.getAttribute("namespace") ?? undefined,
      url: attribute("url"),
      title: attribute("page-title"),
      token: this.token,
      getToken: this.#getToken,
      tokenUrl: attribute("token-url"),
      pagePass: this.pagePass,
      sort: attribute("sort") as CommentsWidgetOptions["sort"],
      headingLevel: this.headingLevel,
      baseUrl: attribute("base-url"),
      cdnBaseUrl: attribute("cdn-base-url"),
      icons: this.#icons,
      classNames: this.#classNames,
      locale: this.locale,
      loading: this.loading,
      markdown: this.markdown,
      mentions: this.#mentions,
      messages: this.#messages,
      live: !this.hasAttribute("no-live"),
      fetch: this.#fetch,
      WebSocket: this.#WebSocket,
      createUploadClient: this.#createUploadClient,
      onCommentPosted: (comment) => this.#emit("calmlens-comment-posted", comment),
      onSessionChange: (author) => this.#emit("calmlens-session-change", author),
      onCountChange: (count) => this.#emit("calmlens-count-change", count),
      onLoadError: (error) => this.#emit("calmlens-load-error", error),
      onSignInRequest: () => this.#emit("calmlens-sign-in-request", undefined),
    };
    if (this.#widget) this.#widget.update(options);
    else this.#widget = createCommentsWidget(this, options);
  }
}

/** Defines `<calmlens-comments>`, if it isn't defined yet. */
export const defineCalmLensCommentsElement = (): void => {
  if (typeof customElements === "undefined") return;
  if (!customElements.get("calmlens-comments")) {
    customElements.define("calmlens-comments", CalmLensCommentsElement);
  }
};

/** A comment thread, for `attach`. The server shows `initialPage`. */
export const commentsWidget: AttachableWidget<
  ElementOptions<
    CalmLensCommentsElement,
    (typeof COMMENTS_PROPERTIES)[number],
    "projectId" | "thread"
  > & { initialPage?: CommentsInitialPage },
  CalmLensCommentsElement
> = /* @__PURE__ */ createElementWidget({
  name: "comments",
  element: CalmLensCommentsElement,
  optionNames: COMMENTS_PROPERTIES,
  preview: ({ initialPage, messages, ...options }, { lang }) =>
    // Not called: the element always has one, which decides whether Sign in shows.
    renderCommentsPreview(initialPage, messages, { ...options, lang, onSignInRequest() {} }),
  root: ({ initialPage }) => serverRoot("comments", initialPage?.thread.settings),
});
