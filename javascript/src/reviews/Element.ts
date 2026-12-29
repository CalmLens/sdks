// `<calmlens-reviews>`: CalmLens Reviews as a custom element. Renders into the page (no shadow
// DOM) so `calmlens/styles.css`, `calmlens/reviews.css` and your own CSS apply.

import { type AttachableWidget, createElementWidget, type ElementOptions } from "../ui/Attach";
import type { WidgetClassNames } from "../ui/ClassNames";
import type {
  CommentsApiError,
  CommentsFetch,
  DiscussionThreadSort,
  RatingSummary,
  WidgetAuthor,
  WidgetPost,
} from "../ui/comments/Api";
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
import type { ReviewsMessages } from "../ui/reviews/Messages";
import { type ReviewsInitialPage, renderReviewsPreview } from "../ui/reviews/Preview";
import {
  createReviewsWidget,
  type ReviewsTokenSource,
  type ReviewsWidget,
  type ReviewsWidgetOptions,
} from "../ui/reviews/Widget";
import { serverRoot } from "../ui/ServerTheme";

const REVIEWS_PROPERTIES = [
  "projectId",
  "thread",
  "namespace",
  "url",
  "pageTitle",
  "token",
  "tokenUrl",
  "sort",
  "headingLevel",
  "showTitle",
  "allowReplies",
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

export interface CalmLensReviewsEvents {
  "calmlens-review-posted": WidgetPost;
  "calmlens-summary-change": RatingSummary;
  "calmlens-session-change": WidgetAuthor | null;
  "calmlens-count-change": number;
  "calmlens-load-error": CommentsApiError;
  "calmlens-sign-in-request": undefined;
}

export class CalmLensReviewsElement extends BaseElement {
  static observedAttributes = [
    "project-id",
    "thread",
    "namespace",
    "url",
    "page-title",
    "token",
    "token-url",
    "sort",
    "heading-level",
    "base-url",
    "cdn-base-url",
    "no-live",
    "loading",
    "no-markdown",
    "locale",
    "no-title",
    "no-replies",
  ];

  #widget?: ReviewsWidget;
  #upgrading = false;
  #connected = false;
  #getToken?: ReviewsTokenSource;
  #icons?: WidgetIcons;
  #classNames?: WidgetClassNames;
  #locale?: LocaleInput;
  #mentions?: MentionOptions;
  #messages?: Partial<ReviewsMessages>;
  #fetch?: CommentsFetch;
  #WebSocket?: typeof WebSocket;
  #createUploadClient?: ReviewsWidgetOptions["createUploadClient"];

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

  get sort(): DiscussionThreadSort | undefined {
    return (this.getAttribute("sort") || undefined) as DiscussionThreadSort | undefined;
  }
  set sort(value: DiscussionThreadSort | undefined) {
    setStringAttr(this, "sort", value);
  }

  get headingLevel(): 1 | 2 | 3 | 4 | 5 | 6 | undefined {
    const level = numberAttribute(this, "heading-level");
    return level && level >= 1 && level <= 6 ? (level as 1 | 2 | 3 | 4 | 5 | 6) : undefined;
  }
  set headingLevel(value: 1 | 2 | 3 | 4 | 5 | 6 | undefined) {
    setNumberAttr(this, "heading-level", value);
  }

  get showTitle(): boolean {
    return !this.hasAttribute("no-title");
  }
  set showTitle(value: boolean) {
    setBooleanAttr(this, "no-title", !value);
  }

  get allowReplies(): boolean {
    return !this.hasAttribute("no-replies");
  }
  set allowReplies(value: boolean) {
    setBooleanAttr(this, "no-replies", !value);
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

  get getToken(): ReviewsTokenSource | undefined {
    return this.#getToken;
  }
  set getToken(value: ReviewsTokenSource | undefined) {
    this.#getToken = value;
    if (!this.#upgrading) this.#render();
  }

  get messages(): Partial<ReviewsMessages> | undefined {
    return this.#messages;
  }
  set messages(value: Partial<ReviewsMessages> | undefined) {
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

  get fetch(): CommentsFetch | undefined {
    return this.#fetch;
  }
  set fetch(value: CommentsFetch | undefined) {
    this.#fetch = value;
    if (!this.#upgrading) this.#render();
  }

  get WebSocket(): typeof WebSocket | undefined {
    return this.#WebSocket;
  }
  set WebSocket(value: typeof WebSocket | undefined) {
    this.#WebSocket = value;
    if (!this.#upgrading) this.#render();
  }

  get createUploadClient(): ReviewsWidgetOptions["createUploadClient"] {
    return this.#createUploadClient;
  }
  set createUploadClient(value: ReviewsWidgetOptions["createUploadClient"]) {
    this.#createUploadClient = value;
    if (!this.#upgrading) this.#render();
  }

  reload(): void {
    this.#widget?.reload();
  }

  connectedCallback() {
    this.#upgrading = true;
    try {
      upgradeProperties(this, REVIEWS_PROPERTIES);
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

  #emit<K extends keyof CalmLensReviewsEvents>(type: K, detail: CalmLensReviewsEvents[K]) {
    dispatchElementEvent(this, type, detail);
  }

  #render() {
    const projectId = this.getAttribute("project-id");
    const thread = this.getAttribute("thread");
    if (!this.#connected || !this.isConnected || !projectId || !thread) return;
    const attribute = (name: string) => this.getAttribute(name) || undefined;
    const options: ReviewsWidgetOptions = {
      projectId,
      thread,
      namespace: this.getAttribute("namespace") ?? undefined,
      url: attribute("url"),
      title: attribute("page-title"),
      token: this.token,
      getToken: this.#getToken,
      tokenUrl: attribute("token-url"),
      sort: attribute("sort") as ReviewsWidgetOptions["sort"],
      headingLevel: this.headingLevel,
      showTitle: !this.hasAttribute("no-title"),
      allowReplies: !this.hasAttribute("no-replies"),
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
      onReviewPosted: (review) => this.#emit("calmlens-review-posted", review),
      onSummaryChange: (summary) => this.#emit("calmlens-summary-change", summary),
      onSessionChange: (author) => this.#emit("calmlens-session-change", author),
      onCountChange: (count) => this.#emit("calmlens-count-change", count),
      onLoadError: (error) => this.#emit("calmlens-load-error", error),
      onSignInRequest: () => this.#emit("calmlens-sign-in-request", undefined),
    };
    if (this.#widget) this.#widget.update(options);
    else this.#widget = createReviewsWidget(this, options);
  }
}

export const defineCalmLensReviewsElement = (): void => {
  if (typeof customElements === "undefined") return;
  if (!customElements.get("calmlens-reviews")) {
    customElements.define("calmlens-reviews", CalmLensReviewsElement);
  }
};

/** A page's reviews, for `attach`. The server shows `initialPage`. */
export const reviewsWidget: AttachableWidget<
  ElementOptions<
    CalmLensReviewsElement,
    (typeof REVIEWS_PROPERTIES)[number],
    "projectId" | "thread"
  > & { initialPage?: ReviewsInitialPage },
  CalmLensReviewsElement
> = /* @__PURE__ */ createElementWidget({
  name: "reviews",
  element: CalmLensReviewsElement,
  optionNames: REVIEWS_PROPERTIES,
  preview: ({ initialPage, messages, icons, ...options }) =>
    renderReviewsPreview(initialPage, messages, icons, options),
  root: ({ initialPage }) => serverRoot("reviews", initialPage?.thread.settings),
});
