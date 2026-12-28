import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { formatDateTime } from "../DateTime";
import { formatMessage } from "../Messages";
import { MountedWidget, ServerRoot, type WidgetHandle, type WidgetLook } from "../MountedWidget";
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
  "onError",
] as const satisfies readonly (keyof ReviewQueueOptions)[];

export interface ReviewQueueWidget extends WidgetHandle<ReviewQueueOptions> {
  /** Reads the queue again from the start. */
  reload(): Promise<void>;
}

const DECISIONS = {
  allowed: "decideAllowed",
  limited: "decideLimited",
  "age-restricted": "decideAgeRestricted",
  blocked: "decideBlocked",
} as const satisfies Record<ReviewQueueDecision, keyof ReviewQueueMessages>;

/** How few items are left before the next page is read. */
const READ_AHEAD = 3;

let nextId = 0;

/** First pages someone has worked on, which are out of date for a widget mounted later. */
const usedPages = new WeakSet<ReviewQueuePage>();

class ReviewQueue extends MountedWidget<ReviewQueueOptions> implements ReviewQueueWidget {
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

  constructor(root: HTMLElement, options: ReviewQueueOptions) {
    super(root, "queue", options);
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
    return mergeText(DEFAULT_REVIEW_QUEUE_MESSAGES, this.options.messages);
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
    this.root.querySelector<HTMLElement>('[data-cl-part="queue-title"]')?.focus();
    if (this.#cursor && this.#items.length < READ_AHEAD) void this.#load();
  }

  async #decide(item: ReviewQueueItem, decision: ReviewQueueDecision): Promise<void> {
    if (this.#deciding) return;
    const text = this.#text;
    const note = this.#note.trim();
    if (item.decision && item.decision !== decision && !note) {
      this.#error = text.noteRequired;
      this.#noteMissing = true;
      this.render();
      this.root.querySelector("textarea")?.focus();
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

  #skip(): void {
    if (this.#deciding) return;
    const [first, ...rest] = this.#items;
    if (first) this.#items = [...rest, first];
    this.#advance("");
  }

  #date(value: Date | string | number): string {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : formatDateTime(date, this.locale, this.timeZone);
  }

  #content(item: ReviewQueueItem, text: ReviewQueueMessages): TemplateResult {
    const { type, url, alt, name } = item;
    if (type === "text" && item.text !== undefined)
      return html`<blockquote data-cl-part="queue-text" dir="auto">${item.text}</blockquote>`;
    if (!url || !isSafeMediaUrl(url))
      return html`<p data-cl-part="queue-cover">${text.noPreview}</p>`;
    const seen = type === "image" || type === "video";
    if (seen && !this.#revealed && this.options.coverMedia !== false)
      return html`<div data-cl-part="queue-cover">
        <p>${text.covered}</p>
        ${buttonTemplate({
          label: text.reveal,
          onClick: () => {
            this.#revealed = true;
            this.render();
            this.root.querySelector<HTMLElement>('[data-cl-part="queue-media"]')?.focus();
          },
        })}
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

  #facts(item: ReviewQueueItem, text: ReviewQueueMessages): TemplateResult {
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

  #review(item: ReviewQueueItem, text: ReviewQueueMessages): TemplateResult {
    const { decisions = ["allowed", "limited", "age-restricted", "blocked"], icons } = this.options;
    const count = String(this.#items.length);
    const noteId = `${this.#id}-note`;
    const errorId = `${this.#id}-error`;
    return html`
      <header data-cl-part="queue-header">
        <h2 data-cl-part="queue-title" tabindex="-1">
          ${formatMessage(this.#cursor ? text.waitingMore : text.waiting, { count })}
        </h2>
        ${
          this.#items.length > 1
            ? buttonTemplate({ label: text.skip, small: true, onClick: () => this.#skip() })
            : nothing
        }
      </header>
      <article data-cl-part="queue-item">
        <div data-cl-part="queue-content">
          ${
            item.context?.length
              ? html`<section aria-label=${text.context} data-cl-part="queue-context">
                <h3>${text.context}</h3>
                <ol>${item.context.map(
                  (post) =>
                    html`<li dir="auto">${post.author ? html`<strong>${post.author}</strong> ` : nothing}${post.text}</li>`,
                )}</ol>
              </section>`
              : nothing
          }
          ${this.#content(item, text)}
        </div>
        ${this.#facts(item, text)}
      </article>
      <div data-cl-part="queue-note">
        <label for=${noteId}>${text.note}</label>
        ${item.decision ? html`<p id="${noteId}-hint">${text.noteHint}</p>` : nothing}
        <textarea
          id=${noteId}
          rows="2"
          maxlength=${this.options.noteMaxLength ?? 1499}
          aria-invalid=${this.#noteMissing ? "true" : nothing}
          aria-describedby=${this.#noteMissing ? errorId : item.decision ? `${noteId}-hint` : nothing}
          .value=${live(this.#note)}
          @input=${(event: InputEvent) => {
            this.#note = (event.currentTarget as HTMLTextAreaElement).value;
            if (!this.#error) return;
            this.#error = "";
            this.#noteMissing = false;
            this.render();
          }}
        ></textarea>
      </div>
      ${errorTemplate({ part: "queue-error", id: errorId, message: this.#error })}
      <div role="group" aria-label=${text.decide} data-cl-part="queue-decisions">
        ${decisions.map((decision) =>
          buttonTemplate({
            label: text[DECISIONS[decision]],
            busy: this.#deciding === decision,
            icons,
            onClick: () => void this.#decide(item, decision),
          }),
        )}
      </div>
    `;
  }

  protected template(): TemplateResult {
    const text = this.#text;
    const [item] = this.#items;
    return html`
      <section aria-label=${text.label} aria-busy=${this.#loading ? "true" : nothing} data-cl-part="queue">
        ${
          item
            ? this.#review(item, text)
            : this.#loading
              ? noticeTemplate({
                  part: "queue-status",
                  tone: "loading",
                  message: text.loading,
                  icons: this.options.icons,
                })
              : this.#loadError
                ? noticeTemplate({
                    part: "queue-status",
                    tone: "error",
                    title: html`<h2 data-cl-part="queue-title" tabindex="-1">${this.#loadError}</h2>`,
                    message: "",
                    action: { label: text.retry, onClick: () => void this.reload() },
                  })
                : noticeTemplate({
                    part: "queue-status",
                    tone: "empty",
                    title: html`<h2 data-cl-part="queue-title" tabindex="-1">${text.emptyTitle}</h2>`,
                    message: text.empty,
                    action: { label: text.refresh, onClick: () => void this.reload() },
                  })
        }
        <p data-cl-part="sr" role="status">${this.#announcement}</p>
      </section>
    `;
  }
}

/**
 * Shows your reviewers one waiting item at a time, and records what they decide. It reads and
 * decides through your server, so no API key reaches the browser.
 */
export const createReviewQueue = (
  root: HTMLElement,
  options: ReviewQueueOptions,
): ReviewQueueWidget => new ReviewQueue(root, options).mount();

/** `initialPage`'s first item, or that the queue is loading, until the widget mounts. */
export const renderReviewQueuePreview = (
  options: Partial<ReviewQueueOptions>,
  { lang }: { lang?: string } = {},
): string => new ReviewQueue(ServerRoot.element(lang), options as ReviewQueueOptions).html();
