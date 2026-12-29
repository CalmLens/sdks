import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { formatDateTime } from "../DateTime";
import { resolveLocaleMessages } from "../Locale";
import { formatMessage } from "../Messages";
import {
  MountedWidget,
  type PiecesPreview,
  ServerRoot,
  type WidgetHandle,
  type WidgetLook,
} from "../MountedWidget";
import { onceDrawn, type PieceLayout } from "../Pieces";
import { isSafeMediaUrl } from "../SafeUrl";
import { buttonTemplate, errorTemplate, noticeTemplate } from "../WidgetTemplates";
import { errorText, mergeText } from "../WidgetText";
import type { ReviewQueueDecision, ReviewQueueItem } from "./Item";
import { DEFAULT_REVIEW_QUEUE_MESSAGES, type ReviewQueueMessages } from "./Messages";

export interface ReviewQueuePage {
  items: readonly ReviewQueueItem[];
  /** Passed back to `load` for the next page. Leave it out on the last one. */
  nextCursor?: string | null;
}

export interface ReviewQueueVerdict {
  decision: ReviewQueueDecision;
  /** The reviewer's note, or an empty string. */
  note: string;
}

export interface ReviewQueueOptions extends WidgetLook {
  /** Reads waiting items from your server, oldest first. Check there that the caller is a reviewer. */
  load: (cursor?: string) => Promise<ReviewQueuePage>;
  /** The first page, if your server has read it already. The widget starts from it, not `load`. */
  initialPage?: ReviewQueuePage;
  /** Records a decision through your server. An error keeps the item and shows its message. */
  onDecide: (item: ReviewQueueItem, verdict: ReviewQueueVerdict) => void | Promise<void>;
  /** The decisions reviewers can make. Defaults to all four. */
  decisions?: readonly ReviewQueueDecision[];
  /** Covers pictures and videos until the reviewer chooses to look. Defaults to `true`. */
  coverMedia?: boolean;
  /** The longest note, in characters. Defaults to 1,499, the most CalmLens keeps. */
  noteMaxLength?: number;
  messages?: Partial<ReviewQueueMessages>;
  onError?: (error: unknown) => void;
}

export const REVIEW_QUEUE_OPTION_NAMES = [
  "load",
  "initialPage",
  "onDecide",
  "decisions",
  "coverMedia",
  "noteMaxLength",
  "messages",
  "theme",
  "font",
  "icons",
  "classNames",
  "locale",
  "onError",
] as const satisfies readonly (keyof ReviewQueueOptions)[];

/** What the review queue shows, for a layout of your own. */
export interface ReviewQueueState {
  /** The item to decide on, as `load` gave it. */
  item?: ReviewQueueItem;
  /** Every waiting item read so far. The first is `item`. */
  items: readonly ReviewQueueItem[];
  /** Whether more are waiting than were read. */
  hasMore: boolean;
  loading: boolean;
  /** Why the queue couldn't be read. */
  loadError?: string;
  /** Whether the item's picture or video is still covered. */
  covered: boolean;
  /** The reviewer's note so far. */
  note: string;
  /** The decisions reviewers can make. */
  decisions: readonly ReviewQueueDecision[];
  /** The decision being recorded. */
  deciding?: ReviewQueueDecision;
  /** Why the last decision wasn't recorded, such as a missing note. */
  error?: string;
}

export interface ReviewQueueWidget extends WidgetHandle<ReviewQueueOptions> {
  /** Reads the queue again from the start. */
  reload(): Promise<void>;
  readonly state: ReviewQueueState;
  /** Records a decision on the item, with the note, and shows the next one. */
  decide(decision: ReviewQueueDecision): Promise<void>;
  /** Puts the item at the back, and shows the next one. */
  skip(): void;
  /** Uncovers the item's picture or video. */
  reveal(): void;
  setNote(note: string): void;
}

const DECISIONS = {
  allowed: "decideAllowed",
  limited: "decideLimited",
  "age-restricted": "decideAgeRestricted",
  blocked: "decideBlocked",
} as const satisfies Record<ReviewQueueDecision, keyof ReviewQueueMessages>;

const ALL_DECISIONS: readonly ReviewQueueDecision[] = [
  "allowed",
  "limited",
  "age-restricted",
  "blocked",
];

/** How few items are left before the next page is read. */
const READ_AHEAD = 3;

let nextId = 0;

/** First pages someone has worked on, which are out of date for a widget mounted later. */
const usedPages = new WeakSet<ReviewQueuePage>();

class ReviewQueue
  extends MountedWidget<ReviewQueueOptions, ReviewQueueState>
  implements ReviewQueueWidget
{
  readonly #id = `calmlens-queue-${this.server ? "server" : ++nextId}`;
  #items: ReviewQueueItem[] = [];
  /** Decided here, in case a page read at the same time still has them. */
  readonly #decided = new Set<string>();
  #cursor: string | undefined;
  #loading = false;
  #loadError = "";
  #deciding: ReviewQueueDecision | undefined;
  #note = "";
  #error = "";
  #noteMissing = false;
  #revealed = false;
  #announcement = "";
  #session = 0;
  /** Whether it has a page to start from. */
  #started = false;

  constructor(root: HTMLElement, options: ReviewQueueOptions, layout?: PieceLayout) {
    super(root, "queue", options, layout);
    const { initialPage } = options;
    if (initialPage && !usedPages.has(initialPage)) {
      this.#items = [...initialPage.items];
      this.#cursor = initialPage.nextCursor ?? undefined;
      this.#started = true;
    } else this.#loading = this.server;
  }

  override mount(): this {
    super.mount();
    if (!this.#started) void this.reload();
    else if (this.#cursor && this.#items.length < READ_AHEAD) void this.#load();
    return this;
  }

  override destroy(): void {
    this.#session++;
    super.destroy();
  }

  async reload(): Promise<void> {
    this.#session++;
    this.#items = [];
    this.#cursor = undefined;
    this.#loading = false;
    this.#deciding = undefined;
    this.#startItem();
    await this.#load();
  }

  get #text(): ReviewQueueMessages {
    return mergeText(
      DEFAULT_REVIEW_QUEUE_MESSAGES,
      resolveLocaleMessages("queue", this.options.locale, this.options.messages),
    );
  }

  #startItem(): void {
    this.#note = "";
    this.#error = "";
    this.#noteMissing = false;
    this.#revealed = false;
  }

  async #load(): Promise<void> {
    if (this.#loading) return;
    const session = this.#session;
    this.#loading = true;
    this.#loadError = "";
    this.render();
    try {
      const page = await this.options.load(this.#cursor);
      if (session !== this.#session) return;
      const known = new Set(this.#items.map(({ id }) => id));
      this.#items.push(...page.items.filter(({ id }) => !known.has(id) && !this.#decided.has(id)));
      this.#cursor = page.nextCursor ?? undefined;
    } catch (error) {
      if (session !== this.#session) return;
      this.#loadError = errorText(error, this.#text.loadFailed);
      this.options.onError?.(error);
    }
    this.#loading = false;
    this.render();
  }

  /** Shows the next item, and reads more when few are left. */
  #advance(announcement: string): void {
    this.#announcement = announcement;
    this.#startItem();
    this.render();
    onceDrawn(this.layout, () => this.parts("queue-title")[0]?.focus());
    if (this.#cursor && this.#items.length < READ_AHEAD) void this.#load();
  }

  async decide(decision: ReviewQueueDecision): Promise<void> {
    const [item] = this.#items;
    if (!item || this.#deciding) return;
    const text = this.#text;
    const note = this.#note.trim();
    if (item.decision && item.decision !== decision && !note) {
      this.#error = text.noteRequired;
      this.#noteMissing = true;
      this.render();
      this.root
        .querySelector<HTMLElement>(
          '[data-cl-part="queue-note"] textarea, [data-cl-piece="queue-note"]',
        )
        ?.focus();
      return;
    }
    const session = this.#session;
    this.#deciding = decision;
    this.#error = "";
    this.#noteMissing = false;
    this.render();
    try {
      await this.options.onDecide(item, { decision, note });
      if (session !== this.#session) return;
      this.#deciding = undefined;
      this.#decided.add(item.id);
      if (this.options.initialPage) usedPages.add(this.options.initialPage);
      this.#items = this.#items.filter(({ id }) => id !== item.id);
      this.#advance(text.decided);
    } catch (error) {
      this.options.onError?.(error);
      if (session !== this.#session) return;
      this.#deciding = undefined;
      this.#error = errorText(error, text.decideFailed);
      this.render();
    }
  }

  setNote(note: string): void {
    this.#note = note;
    this.#error = "";
    this.#noteMissing = false;
    this.render();
  }

  reveal(): void {
    this.#revealed = true;
    this.render();
    onceDrawn(this.layout, () => this.parts("queue-media")[0]?.focus());
  }

  skip(): void {
    if (this.#deciding) return;
    const [first, ...rest] = this.#items;
    if (first) this.#items = [...rest, first];
    this.#advance("");
  }

  #date(value: Date | string | number): string {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : formatDateTime(date, this.locale, this.timeZone);
  }

  #isCovered({ type, url }: ReviewQueueItem): boolean {
    return (
      (type === "image" || type === "video") &&
      Boolean(url && isSafeMediaUrl(url)) &&
      !this.#revealed &&
      this.options.coverMedia !== false
    );
  }

  #content(item: ReviewQueueItem): TemplateResult {
    const text = this.#text;
    const { type, url, alt, name } = item;
    if (type === "text" && item.text !== undefined)
      return html`<blockquote data-cl-part="queue-text" dir="auto">${item.text}</blockquote>`;
    if (!url || !isSafeMediaUrl(url))
      return html`<p data-cl-part="queue-cover">${text.noPreview}</p>`;
    if (this.#isCovered(item))
      return html`<div data-cl-part="queue-cover">
        <p>${text.covered}</p>
        ${buttonTemplate({ label: text.reveal, onClick: () => this.reveal() })}
      </div>`;
    if (type === "image")
      return html`<img data-cl-part="queue-media" tabindex="-1" src=${url} alt=${alt ?? name ?? ""} />`;
    if (type === "video")
      return html`<video
        data-cl-part="queue-media"
        src=${url}
        aria-label=${alt ?? name ?? nothing}
        controls
        preload="metadata"
      ></video>`;
    if (type === "audio")
      return html`<audio src=${url} aria-label=${alt ?? name ?? nothing} controls preload="metadata"></audio>`;
    return html`<p data-cl-part="queue-cover"><a href=${url} target="_blank" rel="noopener noreferrer">${text.openFile}</a></p>`;
  }

  #facts(item: ReviewQueueItem): TemplateResult {
    const text = this.#text;
    const facts: [string, string | undefined][] = [
      [text.author, item.author],
      [text.reason, item.reason && (text[item.reason] ?? item.reason)],
      [text.reportNote, item.reportNote],
      [text.categories, item.categories?.join(", ")],
      [text.current, item.decision && text[item.decision]],
      [text.queued, item.queuedAt === undefined ? undefined : this.#date(item.queuedAt)],
    ];
    return html`<dl data-cl-part="queue-facts">${facts.map(([label, value]) =>
      value ? html`<div><dt>${label}</dt><dd dir="auto">${value}</dd></div>` : nothing,
    )}</dl>`;
  }

  #title(): TemplateResult {
    const text = this.#text;
    return html`<h2 data-cl-part="queue-title" tabindex="-1">
      ${formatMessage(this.#cursor ? text.waitingMore : text.waiting, { count: String(this.#items.length) })}
    </h2>`;
  }

  #skipButton(): TemplateResult | typeof nothing {
    return this.#items.length > 1
      ? buttonTemplate({ label: this.#text.skip, small: true, onClick: () => this.skip() })
      : nothing;
  }

  #context({ context }: ReviewQueueItem): TemplateResult | typeof nothing {
    const label = this.#text.context;
    return context?.length
      ? html`<section aria-label=${label} data-cl-part="queue-context">
          <h3>${label}</h3>
          <ol>${context.map(
            (post) =>
              html`<li dir="auto">${post.author ? html`<strong>${post.author}</strong> ` : nothing}${post.text}</li>`,
          )}</ol>
        </section>`
      : nothing;
  }

  #noteHint(item: ReviewQueueItem): TemplateResult | typeof nothing {
    return item.decision ? html`<p id="${this.#id}-note-hint">${this.#text.noteHint}</p>` : nothing;
  }

  /** The note's box, which has its own name when it's a piece. */
  #noteBox(item: ReviewQueueItem, isPiece = false): TemplateResult {
    const describedBy = this.#noteMissing ? "error" : item.decision ? "note-hint" : undefined;
    return html`<textarea
      id="${this.#id}-note"
      data-cl-part=${isPiece ? "queue-note" : nothing}
      aria-label=${isPiece ? this.#text.note : nothing}
      rows="2"
      maxlength=${this.options.noteMaxLength ?? 1499}
      aria-invalid=${this.#noteMissing ? "true" : nothing}
      aria-describedby=${describedBy ? `${this.#id}-${describedBy}` : nothing}
      .value=${live(this.#note)}
      @input=${(event: InputEvent) => this.setNote((event.currentTarget as HTMLTextAreaElement).value)}
    ></textarea>`;
  }

  #errorTemplate(): TemplateResult | typeof nothing {
    return errorTemplate({
      part: "queue-error",
      id: `${this.#id}-error`,
      message: this.#error,
    });
  }

  get #decisions(): readonly ReviewQueueDecision[] {
    return this.options.decisions ?? ALL_DECISIONS;
  }

  #decideButton(decision: ReviewQueueDecision): TemplateResult {
    return buttonTemplate({
      label: this.#text[DECISIONS[decision]],
      busy: this.#deciding === decision,
      icons: this.options.icons,
      onClick: () => void this.decide(decision),
    });
  }

  #decisionsTemplate(): TemplateResult {
    return html`<div role="group" aria-label=${this.#text.decide} data-cl-part="queue-decisions">
      ${this.#decisions.map((decision) => this.#decideButton(decision))}
    </div>`;
  }

  #review(item: ReviewQueueItem): TemplateResult {
    return html`
      <header data-cl-part="queue-header">
        ${this.#title()}
        ${this.#skipButton()}
      </header>
      <article data-cl-part="queue-item">
        <div data-cl-part="queue-content">
          ${this.#context(item)}
          ${this.#content(item)}
        </div>
        ${this.#facts(item)}
      </article>
      <div data-cl-part="queue-note">
        <label for="${this.#id}-note">${this.#text.note}</label>
        ${this.#noteHint(item)}
        ${this.#noteBox(item)}
      </div>
      ${this.#errorTemplate()}
      ${this.#decisionsTemplate()}
    `;
  }

  /** What stands in for an item: that the queue is loading, empty or couldn't be read. */
  #status(): TemplateResult {
    const text = this.#text;
    if (this.#loading)
      return noticeTemplate({
        part: "queue-status",
        tone: "loading",
        message: text.loading,
        icons: this.options.icons,
      });
    const title = this.#loadError || text.emptyTitle;
    return noticeTemplate({
      part: "queue-status",
      tone: this.#loadError ? "error" : "empty",
      title: html`<h2 data-cl-part="queue-title" tabindex="-1">${title}</h2>`,
      message: this.#loadError ? "" : text.empty,
      action: {
        label: this.#loadError ? text.retry : text.refresh,
        onClick: () => void this.reload(),
      },
    });
  }

  #announcementTemplate(): TemplateResult {
    return html`<p data-cl-part="sr" role="status">${this.#announcement}</p>`;
  }

  protected template(): TemplateResult {
    const [item] = this.#items;
    return html`
      <section aria-label=${this.#text.label} aria-busy=${this.#loading ? "true" : nothing} data-cl-part="queue">
        ${item ? this.#review(item) : this.#status()}
        ${this.#announcementTemplate()}
      </section>
    `;
  }

  protected override piece(name: string, key?: unknown): TemplateResult | typeof nothing {
    const [item] = this.#items;
    if (name === "announcement") return this.#announcementTemplate();
    if (name === "status") return item ? nothing : this.#status();
    if (!item) return nothing;
    switch (name) {
      case "title":
        return this.#title();
      case "skip":
        return this.#skipButton();
      case "context":
        return this.#context(item);
      case "content":
        return html`<div data-cl-part="queue-content">${this.#content(item)}</div>`;
      case "facts":
        return this.#facts(item);
      case "note":
        return this.#noteBox(item, true);
      case "note-hint":
        return this.#noteHint(item);
      case "error":
        return this.#errorTemplate();
      case "decisions":
        return this.#decisionsTemplate();
      case "decide":
        return this.#decideButton(key as ReviewQueueDecision);
      default:
        return nothing;
    }
  }

  protected override snapshot(): ReviewQueueState {
    const [item] = this.#items;
    return {
      item,
      items: [...this.#items],
      hasMore: this.#cursor !== undefined,
      loading: this.#loading,
      loadError: this.#loadError || undefined,
      covered: item !== undefined && this.#isCovered(item),
      note: this.#note,
      decisions: this.#decisions,
      deciding: this.#deciding,
      error: this.#error || undefined,
    };
  }
}

/**
 * Shows your reviewers one waiting item at a time, and records what they decide. It reads and
 * decides through your server, so no API key reaches the browser.
 */
export const createReviewQueue = (
  root: HTMLElement,
  options: ReviewQueueOptions,
  layout?: PieceLayout,
): ReviewQueueWidget => new ReviewQueue(root, options, layout).mount();

/** `initialPage`'s first item, or that the queue is loading, until the widget mounts. */
export const renderReviewQueuePreview = (
  options: Partial<ReviewQueueOptions>,
  { lang }: { lang?: string } = {},
): string => new ReviewQueue(ServerRoot.element(lang), options as ReviewQueueOptions).html();

/** The queue's parts as they're first shown, for a layout of the app's own. */
export const reviewQueuePieces = (options: ReviewQueueOptions): PiecesPreview<ReviewQueueState> =>
  new ReviewQueue(ServerRoot.element(), options).pieces();
