// `<calmlens-comments>`: CalmLens Comments as a custom element. Like the other elements, it
// renders into the page (no shadow DOM), so `calmlens/styles.css` and your own CSS apply.

import type { Commenter, CommentsApiError, CommentsFetch, WidgetComment } from "../ui/comments/Api";
import type { CommentsMessages } from "../ui/comments/Messages";
import {
  type CommenterTokenSource,
  type CommentsWidget,
  type CommentsWidgetOptions,
  createCommentsWidget,
} from "../ui/comments/Widget";
import type { WidgetIcons } from "../ui/Icons";

// SSR and workers have no custom elements; the class is only defined where it can run.
const BaseElement = (
  typeof HTMLElement === "undefined" ? class {} : HTMLElement
) as typeof HTMLElement;

const PROPERTIES = [
  "getToken",
  "icons",
  "messages",
  "fetch",
  "WebSocket",
  "createUploadClient",
] as const;

/** The `detail` of each event `<calmlens-comments>` dispatches. */
export interface CalmLensCommentsEvents {
  /** A comment was posted, whatever its status. */
  "calmlens-comment-posted": WidgetComment;
  /** The signed-in commenter changed; `null` once signed out. */
  "calmlens-session-change": Commenter | null;
  /** The thread's comment count changed. */
  "calmlens-count-change": number;
  /** The thread couldn't load; `detail` is the error, with its `code`. */
  "calmlens-load-error": CommentsApiError;
  /** The reader pressed Sign in on a project whose readers sign in through your page. */
  "calmlens-sign-in-request": undefined;
}

/**
 * `<calmlens-comments project="proj_…" thread="article-1842">` shows a page's comment thread.
 * Attributes: `project`, `thread`, `namespace`, `url` and `page-title` (the page's, for reply emails), `token` (a
 * commenter token your server signed), `sort`, `base-url`, `cdn-base-url` and `no-live`.
 * Set the `getToken` and `messages` properties from script. It dispatches
 * `calmlens-comment-posted`, `calmlens-session-change`, `calmlens-count-change`,
 * `calmlens-load-error` and `calmlens-sign-in-request`.
 */
export class CalmLensCommentsElement extends BaseElement {
  static observedAttributes = [
    "project",
    "thread",
    "namespace",
    "url",
    "page-title",
    "token",
    "sort",
    "base-url",
    "cdn-base-url",
    "no-live",
  ];

  #widget?: CommentsWidget;
  #getToken?: CommenterTokenSource;
  #icons?: WidgetIcons;
  #messages?: Partial<CommentsMessages>;
  #fetch?: CommentsFetch;
  #WebSocket?: typeof WebSocket;
  #createUploadClient?: CommentsWidgetOptions["createUploadClient"];

  /** Returns a commenter token for your page's signed-in user, or nothing when signed out. */
  get getToken(): CommenterTokenSource | undefined {
    return this.#getToken;
  }
  set getToken(value: CommenterTokenSource | undefined) {
    this.#getToken = value;
    this.#render();
  }

  /** Replaces some or all of the text the widget shows. */
  get messages(): Partial<CommentsMessages> | undefined {
    return this.#messages;
  }
  set messages(value: Partial<CommentsMessages> | undefined) {
    this.#messages = value;
    this.#render();
  }
  get icons(): WidgetIcons | undefined {
    return this.#icons;
  }
  set icons(value: WidgetIcons | undefined) {
    this.#icons = value;
    this.#render();
  }

  /** The `fetch` the widget calls, such as a test's. */
  get fetch(): CommentsFetch | undefined {
    return this.#fetch;
  }
  set fetch(value: CommentsFetch | undefined) {
    this.#fetch = value;
    this.#render();
  }

  /** The `WebSocket` the live updates use, such as a test's. */
  get WebSocket(): typeof WebSocket | undefined {
    return this.#WebSocket;
  }
  set WebSocket(value: typeof WebSocket | undefined) {
    this.#WebSocket = value;
    this.#render();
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
    this.#render();
  }

  connectedCallback() {
    // Properties set before the element was defined are plain own properties hiding the setters.
    const record = this as unknown as Record<string, unknown>;
    for (const name of PROPERTIES) {
      if (!Object.hasOwn(this, name)) continue;
      const value = record[name];
      delete record[name];
      record[name] = value;
    }
    this.#render();
  }

  attributeChangedCallback() {
    this.#render();
  }

  disconnectedCallback() {
    this.#widget?.destroy();
    this.#widget = undefined;
  }

  #emit<K extends keyof CalmLensCommentsEvents>(type: K, detail: CalmLensCommentsEvents[K]) {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true }));
  }

  #render() {
    const project = this.getAttribute("project");
    const thread = this.getAttribute("thread");
    if (!this.isConnected || !project || !thread) return;
    const attribute = (name: string) => this.getAttribute(name) || undefined;
    const options: CommentsWidgetOptions = {
      project,
      thread,
      namespace: this.getAttribute("namespace") ?? undefined,
      url: attribute("url"),
      title: attribute("page-title"),
      token: attribute("token"),
      getToken: this.#getToken,
      sort: attribute("sort") as CommentsWidgetOptions["sort"],
      baseUrl: attribute("base-url"),
      cdnBaseUrl: attribute("cdn-base-url"),
      icons: this.#icons,
      messages: this.#messages,
      live: !this.hasAttribute("no-live"),
      fetch: this.#fetch,
      WebSocket: this.#WebSocket,
      createUploadClient: this.#createUploadClient,
      onCommentPosted: (comment) => this.#emit("calmlens-comment-posted", comment),
      onSessionChange: (commenter) => this.#emit("calmlens-session-change", commenter),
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

defineCalmLensCommentsElement();

declare global {
  interface HTMLElementTagNameMap {
    "calmlens-comments": CalmLensCommentsElement;
  }
  interface HTMLElementEventMap {
    "calmlens-comment-posted": CustomEvent<WidgetComment>;
    "calmlens-session-change": CustomEvent<Commenter | null>;
    "calmlens-count-change": CustomEvent<number>;
    "calmlens-load-error": CustomEvent<CommentsApiError>;
    "calmlens-sign-in-request": CustomEvent<undefined>;
  }
}
