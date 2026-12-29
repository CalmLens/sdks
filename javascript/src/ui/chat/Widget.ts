import { html, nothing, type TemplateResult } from "lit-html";
import { repeat } from "lit-html/directives/repeat.js";
import { composerPreviewHtml } from "../composer/View";
import type { ComposerOptions, ComposerSubmission, ComposerWidget } from "../composer/Widget";
import { createComposer } from "../composer/Widget";
import { mountFloatingOverlay } from "../FloatingOverlay";
import { resolveLocaleMessages } from "../Locale";
import { formatMessage } from "../Messages";
import {
  MountedWidget,
  type PiecesPreview,
  ServerRoot,
  type WidgetHandle,
  type WidgetLook,
} from "../MountedWidget";
import { type PieceLayout, partSelector } from "../Pieces";
import { isSafeMediaUrl } from "../SafeUrl";
import { Markup } from "../ServerHtml";
import { computeVirtualRange } from "../VirtualWindow";
import { buttonTemplate, iconTemplate, noticeTemplate } from "../WidgetTemplates";
import { errorText, mergeText } from "../WidgetText";
import { type ChatMessages, DEFAULT_CHAT_MESSAGES } from "./Messages";
import type { ChatItemStatus } from "./State";

export interface ChatAttachment {
  type: "image" | "video" | "audio" | "file";
  url: string;
  /** The file's name, shown for a `file`. */
  name?: string;
  /** Describes an image. */
  alt?: string;
  width?: number;
  height?: number;
}

/** An emoji people reacted to a message with. */
export interface ChatReaction {
  emoji: string;
  /** How many people did. Shown from two. */
  count?: number;
  /** Whether the reader is one of them. */
  mine?: boolean;
}

/** An emoji the reader can react with, and its name for a screen reader. */
export interface ChatReactionChoice {
  emoji: string;
  label: string;
}

export const DEFAULT_CHAT_REACTIONS: readonly ChatReactionChoice[] = [
  { emoji: "❤️", label: "Love" },
  { emoji: "😂", label: "Funny" },
  { emoji: "😮", label: "Surprised" },
  { emoji: "😢", label: "Sad" },
  { emoji: "👍", label: "Like" },
];

export interface ChatItem {
  id: string;
  /** Whether the reader wrote it. */
  mine?: boolean;
  author?: { name: string; avatarUrl?: string };
  text?: string;
  attachments?: readonly ChatAttachment[];
  sentAt: Date | string | number;
  /** Defaults to `sent`. Someone else's message only shows once it's sent. */
  status?: ChatItemStatus;
  /**
   * Your own note in place of the usual one for its status, such as why it was refused, or on a
   * covered message's cover. On someone else's message it shows under it, such as a safety tip.
   */
  statusText?: string;
  /**
   * Hides the message behind a cover until the reader chooses to see it. Leave its `text` and
   * `attachments` out to keep them on your server until then, and return them from `onReveal`.
   */
  covered?: boolean;
  /** Whether the other person has read it. */
  read?: boolean;
  reactions?: readonly ChatReaction[];
}

export type ChatRevealed = Pick<ChatItem, "text" | "attachments">;

/** What the chat's own composer takes. The chat sets the rest. */
export type ChatComposerOptions = Omit<
  ComposerOptions,
  | "value"
  | "clearOnSubmit"
  | "onSubmit"
  | "onSubmitted"
  | "onCancel"
  | "cancelLabel"
  | "theme"
  | "font"
  | "icons"
>;

export interface ChatOptions extends WidgetLook {
  /** The messages, oldest first. They come from your own chat service, so pass new ones as they arrive. */
  items: readonly ChatItem[];
  /** Accessible name of the list of messages, such as `Chat with Sam`. */
  label?: string;
  /** Shows a button that loads earlier messages. */
  hasOlder?: boolean;
  /** Who's typing. */
  typing?: readonly string[];
  disabled?: boolean;
  /** Options for the message box. It takes files with `attachments: true`. */
  composer?: ChatComposerOptions;
  /** The emoji offered with `onReact`, five common ones by default. Each has a name of its own. */
  reactionChoices?: readonly ChatReactionChoice[];
  messages?: Partial<ChatMessages>;
  /**
   * Sends a message through your server. An error keeps what was written and shows its message.
   * Without `onSend` there's no message box.
   */
  onSend?: (message: ComposerSubmission) => void | Promise<void>;
  /** Sends a failed message again. */
  onRetry?: (item: ChatItem) => void | Promise<void>;
  /** The reader chose to see a covered message. Return its content if you held it back. */
  onReveal?: (
    item: ChatItem,
  ) => undefined | ChatRevealed | void | Promise<undefined | ChatRevealed | void>;
  onReport?: (item: ChatItem) => void;
  /** The reader reacted to someone else's message, or took their reaction back (`null`). */
  onReact?: (item: ChatItem, emoji: string | null) => void | Promise<void>;
  onLoadOlder?: () => void | Promise<void>;
  /** The reader is typing. Called at most every three seconds. */
  onTyping?: () => void;
  /** Window large message lists to keep DOM size bounded. Defaults to `true` (`threshold: 60`). */
  virtualize?: boolean | { threshold?: number; estimatedItemHeight?: number; overscan?: number };
  onError?: (error: unknown) => void;
}

export const CHAT_OPTION_NAMES = [
  "items",
  "label",
  "hasOlder",
  "typing",
  "disabled",
  "composer",
  "reactionChoices",
  "messages",
  "theme",
  "font",
  "icons",
  "classNames",
  "locale",
  "virtualize",
  "onSend",
  "onRetry",
  "onReveal",
  "onReport",
  "onReact",
  "onLoadOlder",
  "onTyping",
  "onError",
] as const satisfies readonly (keyof ChatOptions)[];

/** What the chat shows, for a layout of your own. */
export interface ChatWidgetState {
  /** The messages it shows, with what the reader chose to see. */
  items: readonly ChatItem[];
  hasOlder: boolean;
  loadingOlder: boolean;
  /** Whether a message arrived further down than the reader is. */
  hasUnseen: boolean;
  /** Messages being revealed, reacted to or sent again, by ID. */
  busy: readonly string[];
}

export interface ChatWidget extends WidgetHandle<ChatOptions> {
  /** Moves to the message box. */
  focus(): void;
  scrollToEnd(): void;
  readonly state: ChatWidgetState;
  /** Shows a covered message, with what `onReveal` returns. */
  reveal(item: ChatItem): Promise<void>;
  /** Reacts to a message, or takes the same reaction back. */
  react(item: ChatItem, emoji: string): void;
  /** Sends a failed message again, with `onRetry`. */
  retry(item: ChatItem): Promise<void>;
  loadOlder(): Promise<void>;
}

const TYPING_INTERVAL_MS = 3000;
/** How close to the end still counts as reading the newest message. */
const END_MARGIN = 48;

const isShown = (item: ChatItem) => item.mine || (item.status ?? "sent") === "sent";

class Chat extends MountedWidget<ChatOptions, ChatWidgetState> implements ChatWidget {
  #composer: ComposerWidget | undefined;
  #composerRoot: HTMLElement | undefined;
  #revealed = new Map<string, ChatRevealed>();
  #busy = new Set<string>();
  #errors = new Map<string, string>();
  /** The message whose reactions are open to choose from. */
  #reacting: string | undefined;
  #loadingOlder = false;
  #atEnd = true;
  #unseen = false;
  #typedAt = 0;
  #resize: ResizeObserver | undefined;
  #stopReactionsFloat: (() => void) | undefined;
  #scrollOffset = 0;
  #viewportSize = 0;
  #lastRangeKey = "";

  constructor(root: HTMLElement, options: ChatOptions, layout?: PieceLayout) {
    super(root, "chat", options, layout);
    if (!this.server) this.#syncComposer();
  }

  override mount(): this {
    super.mount();
    this.scrollToEnd();
    // Pictures change the list's height as they load.
    if (typeof ResizeObserver !== "undefined") {
      this.#resize = new ResizeObserver(() => {
        if (this.#atEnd) this.scrollToEnd();
      });
      const list = this.#log?.firstElementChild;
      if (list) this.#resize.observe(list);
    }
    return this;
  }

  override update(options: ChatOptions): void {
    const log = this.#log;
    const before = this.options.items;
    const [height, top] = [log?.scrollHeight ?? 0, log?.scrollTop ?? 0];
    super.update(options);
    const after = options.items;
    const last = after.at(-1);
    const added = last !== undefined && last.id !== before.at(-1)?.id;
    if (this.#atEnd || (added && last.mine)) {
      this.scrollToEnd();
      this.#syncReactionsFloat();
      return;
    }
    // The list scrolls from its end, so earlier messages going in above keep the reader's place.
    const older = before[0] && after[0]?.id !== before[0].id && !added;
    if (log && !older) log.scrollTop = top - (log.scrollHeight - height);
    if (added && isShown(last)) {
      this.#unseen = true;
      this.render();
    }
    this.#syncReactionsFloat();
  }

  override destroy(): void {
    this.#stopReactionsFloat?.();
    this.#stopReactionsFloat = undefined;
    this.#resize?.disconnect();
    this.#composer?.destroy();
    super.destroy();
  }

  focus(): void {
    this.#composer?.focus();
  }

  scrollToEnd(): void {
    const log = this.#log;
    if (!log) return;
    log.scrollTop = 0;
    this.#atEnd = true;
    if (this.#unseen) {
      this.#unseen = false;
      this.render();
    }
  }

  get #log() {
    return this.root.querySelector<HTMLElement>(partSelector("chat-log"));
  }

  get #text(): ChatMessages {
    return mergeText(
      DEFAULT_CHAT_MESSAGES,
      resolveLocaleMessages("chat", this.options.locale, this.options.messages),
    );
  }

  protected override optionsChanged(): void {
    const kept = new Set(this.options.items.map((item) => item.id));
    for (const id of this.#revealed.keys()) if (!kept.has(id)) this.#revealed.delete(id);
    this.#syncComposer();
  }

  #syncComposer(): void {
    if (!this.options.onSend) {
      this.#composer?.destroy();
      this.#composer = undefined;
      this.#composerRoot = undefined;
      return;
    }
    const options = this.#composerOptions();
    if (this.#composer) this.#composer.update(options);
    else {
      this.#composerRoot = this.root.ownerDocument.createElement("div");
      this.#composer = createComposer(this.#composerRoot, options);
    }
  }

  #composerOptions(): ComposerOptions {
    const { composer, disabled, icons } = this.options;
    const text = this.#text;
    return {
      label: text.composerLabel,
      placeholder: text.composerPlaceholder,
      submitLabel: text.send,
      rows: 1,
      submitOnEnter: true,
      attachments: false,
      ...composer,
      disabled: disabled || composer?.disabled,
      // The chat around it is already themed.
      theme: null,
      icons,
      messages: {
        submitting: text.sending,
        empty: text.emptyMessage,
        submitFailed: text.sendFailed,
        ...composer?.messages,
      },
      onSubmit: (message) => this.options.onSend?.(message),
      onChange: (value) => {
        composer?.onChange?.(value);
        const now = Date.now();
        if (!value.trim() || now - this.#typedAt < TYPING_INTERVAL_MS) return;
        this.#typedAt = now;
        this.options.onTyping?.();
      },
      onSubmitted: () => {
        this.#typedAt = 0;
        this.focus();
      },
      onError: (error) => {
        composer?.onError?.(error);
        this.options.onError?.(error);
      },
    };
  }

  /** The message box as HTML, for the server. */
  override html(): string {
    return super.html() + (this.options.onSend ? this.#composerMarkup().toString() : "");
  }

  #composerMarkup(): Markup {
    const markup = new Markup("div");
    markup.toString = () =>
      `<div data-cl-widget="composer">${composerPreviewHtml(this.#composerOptions())}</div>`;
    return markup;
  }

  /** Runs one message's action, showing it as busy, and what went wrong. */
  async #run(item: ChatItem, action: () => unknown, fallback: string): Promise<boolean> {
    if (this.#busy.has(item.id)) return false;
    this.#busy.add(item.id);
    this.#errors.delete(item.id);
    this.render();
    try {
      await action();
      return true;
    } catch (error) {
      this.#errors.set(item.id, errorText(error, fallback));
      this.options.onError?.(error);
      return false;
    } finally {
      this.#busy.delete(item.id);
      this.render();
    }
  }

  async reveal(item: ChatItem): Promise<void> {
    const shown = await this.#run(
      item,
      async () => {
        const content = await this.options.onReveal?.(item);
        this.#revealed.set(item.id, content ?? {});
      },
      this.#text.revealFailed,
    );
    if (!shown || this.destroyed) return;
    // The button is gone, so the message it showed takes its place for a keyboard or reader.
    this.parts("chat-bubble")
      .find((bubble) => bubble.dataset.clItem === item.id)
      ?.focus();
    if (this.#atEnd) this.scrollToEnd();
  }

  #reactButton(id: string): HTMLElement | undefined {
    return this.parts("chat-react").find((button) => button.dataset.clReact === id);
  }

  #syncReactionsFloat(): void {
    this.#stopReactionsFloat?.();
    this.#stopReactionsFloat = undefined;
    if (!this.#reacting || this.destroyed || this.server) return;
    const panel = this.root.querySelector<HTMLElement>(partSelector("chat-reaction-choices"));
    const button = this.#reactButton(this.#reacting);
    if (!panel || !button) return;
    this.#stopReactionsFloat = mountFloatingOverlay(button, panel, {
      placement: "top-start",
      offset: 6,
      padding: 8,
      isActive: () => Boolean(this.#reacting) && !this.destroyed,
    });
  }

  #toggleReactions(id: string): void {
    this.#reacting = this.#reacting === id ? undefined : id;
    this.render();
    this.#syncReactionsFloat();
    if (this.#reacting)
      this.root
        .querySelector<HTMLElement>(`${partSelector("chat-reaction-choices")} button`)
        ?.focus();
  }

  #closeReactions(): void {
    const id = this.#reacting;
    if (id === undefined) return;
    this.#stopReactionsFloat?.();
    this.#stopReactionsFloat = undefined;
    this.#reacting = undefined;
    this.render();
    this.#reactButton(id)?.focus();
  }

  react(item: ChatItem, emoji: string): void {
    const chosen = item.reactions?.some((reaction) => reaction.mine && reaction.emoji === emoji);
    this.#closeReactions();
    void this.#run(
      item,
      () => this.options.onReact?.(item, chosen ? null : emoji),
      this.#text.reactFailed,
    );
  }

  #reactionChoices(item: ChatItem, text: ChatMessages): TemplateResult {
    const choices = this.options.reactionChoices ?? DEFAULT_CHAT_REACTIONS;
    return html`<div
      data-cl-part="chat-reaction-choices"
      role="group"
      aria-label=${text.reactions}
      @keydown=${(event: KeyboardEvent) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        this.#closeReactions();
      }}
    >${choices.map(
      ({ emoji, label }) => html`<button
        type="button"
        data-cl-button="icon"
        aria-label=${label}
        title=${label}
        aria-pressed=${String(Boolean(item.reactions?.some((reaction) => reaction.mine && reaction.emoji === emoji)))}
        @click=${() => this.react(item, emoji)}
      >${emoji}</button>`,
    )}</div>`;
  }

  #reactions(item: ChatItem, text: ChatMessages): TemplateResult | typeof nothing {
    if (!item.reactions?.length) return nothing;
    return html`<ul data-cl-part="chat-reactions" aria-label=${text.reactions}>${item.reactions.map(
      ({ emoji, count = 1, mine }) =>
        html`<li ?data-cl-mine-reaction=${Boolean(mine)}>${emoji}${count > 1 ? ` ${count}` : nothing}</li>`,
    )}</ul>`;
  }

  async loadOlder(): Promise<void> {
    if (this.#loadingOlder) return;
    this.#loadingOlder = true;
    this.render();
    try {
      await this.options.onLoadOlder?.();
    } catch (error) {
      this.options.onError?.(error);
    } finally {
      this.#loadingOlder = false;
      this.render();
    }
  }

  async retry(item: ChatItem): Promise<void> {
    await this.#run(item, () => this.options.onRetry?.(item), this.#text.sendFailed);
  }

  /** When a date's day starts. */
  #day(date: Date): number {
    return this.server
      ? Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
      : new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  }

  #dayLabel(date: Date): string {
    const text = this.#text;
    const days = Math.round((this.#day(new Date()) - this.#day(date)) / 86_400_000);
    if (days === 0) return text.today;
    if (days === 1) return text.yesterday;
    return new Intl.DateTimeFormat(this.locale, {
      dateStyle: "long",
      timeZone: this.timeZone,
    }).format(date);
  }

  #attachment(attachment: ChatAttachment, text: ChatMessages): TemplateResult | typeof nothing {
    const { type, url, name, alt, width, height } = attachment;
    if (!isSafeMediaUrl(url)) return nothing;
    switch (type) {
      case "image":
        return html`<img
          data-cl-part="chat-media"
          src=${url}
          alt=${alt ?? text.photo}
          width=${width ?? nothing}
          height=${height ?? nothing}
        />`;
      case "video":
        return html`<video
          data-cl-part="chat-media"
          src=${url}
          aria-label=${alt ?? text.video}
          width=${width ?? nothing}
          height=${height ?? nothing}
          controls
          preload="metadata"
        ></video>`;
      case "audio":
        return html`<audio
          src=${url}
          aria-label=${alt ?? text.audio}
          controls
          preload="metadata"
        ></audio>`;
      default:
        return html`<a href=${url} target="_blank" rel="noopener noreferrer">${name ?? text.file}</a>`;
    }
  }

  #note(item: ChatItem, text: ChatMessages): TemplateResult | typeof nothing {
    const status = item.status ?? "sent";
    const error = this.#errors.get(item.id);
    if (error)
      return html`<p data-cl-part="chat-note" data-cl-tone="problem" role="alert">${error}</p>`;
    if (!item.mine)
      return item.statusText && !(item.covered && !this.#revealed.has(item.id))
        ? html`<p data-cl-part="chat-note">${item.statusText}</p>`
        : nothing;
    if (status === "sent")
      return item.statusText || item.read
        ? html`<p data-cl-part="chat-note">${item.statusText ?? text.read}</p>`
        : nothing;
    const problem = status === "refused" || status === "failed";
    return html`<p data-cl-part="chat-note" data-cl-tone=${problem ? "problem" : nothing}>
      <span>${item.statusText ?? text[status]}</span>
      ${
        status === "failed" && this.options.onRetry
          ? buttonTemplate({
              label: text.retry,
              variant: "bare",
              busy: this.#busy.has(item.id),
              icons: this.options.icons,
              onClick: () => void this.retry(item),
            })
          : nothing
      }
    </p>`;
  }

  /** What a message shows: its cover, or what's under it. */
  #shown(item: ChatItem) {
    const revealed = this.#revealed.get(item.id);
    return {
      covered: Boolean(item.covered && !revealed),
      body: revealed?.text ?? item.text,
      attachments: revealed?.attachments ?? item.attachments ?? [],
    };
  }

  #name(item: ChatItem): string {
    const text = this.#text;
    return item.mine ? text.you : (item.author?.name ?? text.them);
  }

  /** Whether a message starts a day, or follows another by the same person. */
  #place(item: ChatItem) {
    const shown = this.#items;
    const previous = shown[shown.findIndex(({ id }) => id === item.id) - 1];
    const sentAt = new Date(item.sentAt);
    const dated = !Number.isNaN(sentAt.getTime());
    const newDay =
      dated && (!previous || this.#day(new Date(previous.sentAt)) !== this.#day(sentAt));
    const grouped =
      !newDay && previous?.mine === item.mine && previous?.author?.name === item.author?.name;
    return { sentAt, dated, newDay, grouped };
  }

  get #items(): ChatItem[] {
    return this.options.items.filter(isShown);
  }

  #dayTemplate(item: ChatItem): TemplateResult | typeof nothing {
    const { newDay, sentAt } = this.#place(item);
    return newDay
      ? html`<li data-cl-part="chat-day"><time datetime=${sentAt.toISOString()}>${this.#dayLabel(sentAt)}</time></li>`
      : nothing;
  }

  #avatar(item: ChatItem): TemplateResult | typeof nothing {
    const avatar = item.author?.avatarUrl;
    return item.mine || !avatar || !isSafeMediaUrl(avatar)
      ? nothing
      : html`<img data-cl-part="chat-avatar" src=${avatar} alt="" width="32" height="32" />`;
  }

  /** Who wrote it, which only a screen reader is told where the page already shows it. */
  #author(item: ChatItem): TemplateResult {
    return item.mine || !item.author || this.#place(item).grouped
      ? html`<span data-cl-part="sr">${this.#name(item)}:</span>`
      : html`<span data-cl-part="chat-author" dir="auto">${this.#name(item)}</span>`;
  }

  #bubble(item: ChatItem): TemplateResult {
    const text = this.#text;
    const { covered, body, attachments } = this.#shown(item);
    return html`
      <div data-cl-part="chat-bubble" data-cl-item=${item.id} tabindex="-1" ?data-cl-covered=${covered}>
        ${
          covered
            ? html`
              <p>${item.statusText ?? text.covered}</p>
              ${buttonTemplate({
                label: text.reveal,
                small: true,
                busy: this.#busy.has(item.id),
                icons: this.options.icons,
                onClick: () => void this.reveal(item),
              })}
            `
            : html`
              ${attachments.map((attachment) => this.#attachment(attachment, text))}
              ${body ? html`<p dir="auto">${body}</p>` : nothing}
            `
        }
      </div>
    `;
  }

  #reactTemplate(item: ChatItem): TemplateResult | typeof nothing {
    if (item.mine || !this.options.onReact || this.#shown(item).covered) return nothing;
    const label = formatMessage(this.#text.react, { name: this.#name(item) });
    return html`<button
      type="button"
      data-cl-button="icon"
      data-cl-part="chat-react"
      data-cl-react=${item.id}
      aria-label=${label}
      title=${label}
      aria-expanded=${String(this.#reacting === item.id)}
      @click=${() => this.#toggleReactions(item.id)}
    >${iconTemplate("react", this.options.icons, undefined, 16)}</button>`;
  }

  #reportTemplate(item: ChatItem): TemplateResult | typeof nothing {
    const { onReport } = this.options;
    if (item.mine || !onReport) return nothing;
    const label = formatMessage(this.#text.report, { name: this.#name(item) });
    return html`<button
      type="button"
      data-cl-button="icon"
      data-cl-part="chat-report"
      aria-label=${label}
      title=${label}
      @click=${() => onReport(item)}
    >${iconTemplate("report", this.options.icons, undefined, 16)}</button>`;
  }

  #choicesTemplate(item: ChatItem): TemplateResult | typeof nothing {
    return this.#reacting === item.id && this.options.onReact && !this.#shown(item).covered
      ? this.#reactionChoices(item, this.#text)
      : nothing;
  }

  #time(item: ChatItem): TemplateResult | typeof nothing {
    const { dated, sentAt } = this.#place(item);
    return dated
      ? html`<time datetime=${sentAt.toISOString()}>${new Intl.DateTimeFormat(this.locale, { timeStyle: "short", timeZone: this.timeZone }).format(sentAt)}</time>`
      : nothing;
  }

  #item(item: ChatItem): TemplateResult {
    const { covered, body, attachments } = this.#shown(item);
    return html`
      <li
        data-cl-part="chat-item"
        ?data-cl-mine=${Boolean(item.mine)}
        ?data-cl-grouped=${this.#place(item).grouped}
        data-cl-status=${item.status ?? "sent"}
      >
        ${this.#avatar(item)}
        <div data-cl-part="chat-content">
          ${this.#author(item)}
          <div data-cl-part="chat-row" ?hidden=${Boolean(item.mine) && !covered && !body && attachments.length === 0}>
            ${this.#bubble(item)}
            ${this.#reactTemplate(item)}
            ${this.#reportTemplate(item)}
          </div>
          ${this.#choicesTemplate(item)}
          ${this.#reactions(item, this.#text)}
          <div data-cl-part="chat-meta">
            ${this.#time(item)}
            ${this.#note(item, this.#text)}
          </div>
        </div>
      </li>
    `;
  }

  #olderTemplate(): TemplateResult | typeof nothing {
    return this.options.hasOlder
      ? buttonTemplate({
          label: this.#text.loadOlder,
          small: true,
          busy: this.#loadingOlder,
          icons: this.options.icons,
          onClick: () => void this.loadOlder(),
        })
      : nothing;
  }

  #virtualRange(total: number) {
    const opt = this.options.virtualize;
    if (opt === false || this.server) {
      return { start: 0, end: total, paddingStart: 0, paddingEnd: 0, virtualized: false };
    }
    const cfg = typeof opt === "object" ? opt : {};
    // In column-reverse chat logs, `scrollOffset = 0` is the newest end (bottom of `items`).
    const fromBottom = computeVirtualRange({
      totalCount: total,
      itemSize: cfg.estimatedItemHeight ?? 72,
      viewportSize: this.#viewportSize,
      scrollOffset: this.#scrollOffset,
      overscan: cfg.overscan ?? 8,
      threshold: cfg.threshold ?? 60,
    });
    if (!fromBottom.virtualized) return fromBottom;
    // Flip indices so `start..end` addresses oldest-first `this.#items`.
    return {
      start: Math.max(0, total - fromBottom.end),
      end: Math.max(0, total - fromBottom.start),
      paddingStart: fromBottom.paddingEnd,
      paddingEnd: fromBottom.paddingStart,
      virtualized: true,
    };
  }

  #listTemplate(): TemplateResult {
    const items = this.#items;
    const range = this.#virtualRange(items.length);
    const slice = range.virtualized ? items.slice(range.start, range.end) : items;
    this.#lastRangeKey = `${items.length}:${range.start}:${range.end}`;
    return html`<ol data-cl-part="chat-list">${
      range.paddingStart > 0
        ? html`<li aria-hidden="true" data-cl-part="chat-spacer" style="height:${range.paddingStart}px"></li>`
        : nothing
    }${repeat(
      slice,
      (item) => item.id,
      (item) => html`${this.#dayTemplate(item)}${this.#item(item)}`,
    )}${
      range.paddingEnd > 0
        ? html`<li aria-hidden="true" data-cl-part="chat-spacer" style="height:${range.paddingEnd}px"></li>`
        : nothing
    }</ol>`;
  }

  #emptyTemplate(): TemplateResult {
    return noticeTemplate({ part: "chat-empty", tone: "empty", message: this.#text.empty });
  }

  #logTemplate(): TemplateResult {
    return html`
      <div
        data-cl-part="chat-log"
        role="log"
        aria-label=${this.options.label ?? this.#text.label}
        tabindex="0"
        @scroll=${(event: Event) => {
          const log = event.currentTarget as HTMLElement;
          this.#scrollOffset = Math.abs(log.scrollTop);
          this.#viewportSize = log.clientHeight;
          this.#atEnd = this.#scrollOffset < END_MARGIN;
          const total = this.#items.length;
          const next = this.#virtualRange(total);
          const nextKey = `${total}:${next.start}:${next.end}`;
          let needsRender = nextKey !== this.#lastRangeKey;
          if (this.#atEnd && this.#unseen) {
            this.#unseen = false;
            needsRender = true;
          }
          if (needsRender) this.render();
        }}
      >
        <div data-cl-part="chat-scroll">
          ${this.options.hasOlder ? html`<div data-cl-part="chat-older">${this.#olderTemplate()}</div>` : nothing}
          ${this.#items.length > 0 ? this.#listTemplate() : this.#emptyTemplate()}
        </div>
      </div>
    `;
  }

  #jumpTemplate(): TemplateResult | typeof nothing {
    return this.#unseen
      ? buttonTemplate({
          label: this.#text.newMessages,
          variant: "primary",
          small: true,
          onClick: () => this.scrollToEnd(),
        })
      : nothing;
  }

  #typingTemplate(): TemplateResult {
    const { typing = [] } = this.options;
    const text = this.#text;
    return html`
      <p data-cl-part="chat-typing" role="status">${
        typing.length === 0
          ? nothing
          : typing.length === 1
            ? formatMessage(text.typing, { name: typing[0] ?? "" })
            : text.typingSeveral
      }</p>
    `;
  }

  protected template(): TemplateResult {
    return html`
      <div data-cl-part="chat-frame">
        ${this.#logTemplate()}
        ${this.#unseen ? html`<div data-cl-part="chat-jump">${this.#jumpTemplate()}</div>` : nothing}
      </div>
      ${this.#typingTemplate()}
      ${this.#composerRoot ?? nothing}
    `;
  }

  protected override piece(name: string, key?: unknown): TemplateResult | typeof nothing {
    switch (name) {
      case "log":
        return this.#logTemplate();
      case "load-older":
        return this.#olderTemplate();
      case "list":
        return this.#items.length > 0 ? this.#listTemplate() : nothing;
      case "empty":
        return this.#items.length > 0 ? nothing : this.#emptyTemplate();
      case "jump":
        return this.#jumpTemplate();
      case "typing":
        return this.#typingTemplate();
      case "composer":
        return this.options.onSend
          ? html`<div data-cl-part="chat-composer">${this.#composerRoot ?? this.#composerMarkup()}</div>`
          : nothing;
    }
    const { id } = key as ChatItem;
    // As the app gave it, without what the reader has revealed since.
    const item = this.options.items.find((other) => other.id === id) ?? (key as ChatItem);
    switch (name) {
      case "day":
        return this.#dayTemplate(item);
      case "item":
        return this.#item(item);
      case "avatar":
        return this.#avatar(item);
      case "author":
        return this.#author(item);
      case "bubble":
        return this.#bubble(item);
      case "react":
        return this.#reactTemplate(item);
      case "report":
        return this.#reportTemplate(item);
      case "reaction-choices":
        return this.#choicesTemplate(item);
      case "reactions":
        return this.#reactions(item, this.#text);
      case "time":
        return this.#time(item);
      case "note":
        return this.#note(item, this.#text);
      default:
        return nothing;
    }
  }

  protected override snapshot(): ChatWidgetState {
    return {
      items: this.#items.map((item) =>
        this.#revealed.has(item.id)
          ? { ...item, ...this.#revealed.get(item.id), covered: false }
          : item,
      ),
      hasOlder: Boolean(this.options.hasOlder),
      loadingOlder: this.#loadingOlder,
      hasUnseen: this.#unseen,
      busy: [...this.#busy],
    };
  }
}

/**
 * A conversation: its messages, and a box to write one. It shows what moderation did to each
 * message, and sends and receives through your own chat service.
 */
export const createChat = (
  root: HTMLElement,
  options: ChatOptions,
  layout?: PieceLayout,
): ChatWidget => new Chat(root, options, layout).mount();

/** The conversation as it's first read, until the chat mounts. Covered messages stay covered. */
export const renderChatPreview = (options: ChatOptions, { lang }: { lang?: string } = {}): string =>
  new Chat(ServerRoot.element(lang), options).html();

/** The chat's parts as they're first read, for a layout of the app's own. */
export const chatPieces = (options: ChatOptions): PiecesPreview<ChatWidgetState> =>
  new Chat(ServerRoot.element(), options).pieces();
