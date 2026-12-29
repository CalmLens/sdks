import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { resolveLocaleMessages } from "../Locale";
import {
  MountedWidget,
  type PiecesPreview,
  ServerRoot,
  type WidgetHandle,
  type WidgetLook,
} from "../MountedWidget";
import { onceDrawn, type PieceLayout, partSelector } from "../Pieces";
import { buttonTemplate, errorTemplate } from "../WidgetTemplates";
import { errorText, mergeText } from "../WidgetText";
import { DEFAULT_REPORT_MESSAGES, type ReportMessages } from "./Messages";

export interface ReportReason {
  id: string;
  label: string;
  /** Asks for more detail before the report can be sent. */
  noteRequired?: boolean;
}

export interface ReportSubmission<S = unknown> {
  /** The chosen reason's `id`. */
  reason: string;
  /** What the reader added, or an empty string. */
  note: string;
  /** What's being reported: whatever `show` or the `subject` option was given. */
  subject: S | undefined;
}

export interface ReportDialogOptions<S = unknown> extends WidgetLook {
  /** Opens and closes the dialog. Leave it out to call `show()` and `close()` instead. */
  open?: boolean;
  /** What's being reported, such as an asset ID. It's passed back to `onReport`. */
  subject?: S;
  /** Your own reasons, in place of the usual ones. */
  reasons?: readonly ReportReason[];
  /** The longest note, in characters. Defaults to 1,000. */
  noteMaxLength?: number;
  messages?: Partial<ReportMessages>;
  /** Sends the report through your server. An error keeps the form open and shows its message. */
  onReport?: (report: ReportSubmission<S>) => void | Promise<void>;
  /** Called however the dialog closes. */
  onClose?: () => void;
  onError?: (error: unknown) => void;
}

export const REPORT_DIALOG_OPTION_NAMES = [
  "open",
  "subject",
  "reasons",
  "noteMaxLength",
  "messages",
  "theme",
  "font",
  "icons",
  "classNames",
  "locale",
  "onReport",
  "onClose",
  "onError",
] as const satisfies readonly (keyof ReportDialogOptions)[];

/** What the report dialog shows, for a layout of your own. */
export interface ReportDialogState<S = unknown> {
  open: boolean;
  /** What's being reported. */
  subject: S | undefined;
  reasons: readonly ReportReason[];
  /** The chosen reason's `id`. */
  reason?: string;
  note: string;
  /** Whether the chosen reason needs a note. */
  noteRequired: boolean;
  /** Whether the report is being sent. */
  busy: boolean;
  /** Whether the report was sent, and the reader is thanked. */
  done: boolean;
  /** Why the report wasn't sent. */
  error?: string;
}

export interface ReportDialogWidget<S = unknown> extends WidgetHandle<ReportDialogOptions<S>> {
  /** Opens an empty form, for `subject` when given. */
  show(subject?: S): void;
  close(): void;
  readonly state: ReportDialogState<S>;
  /** Chooses a reason, by its `id`. */
  setReason(reason: string): void;
  setNote(note: string): void;
  /** Sends the report with `onReport`, or says what's missing. */
  submit(): Promise<void>;
}

const REASONS = [
  "harassment",
  "hate",
  "sexual",
  "violence",
  "selfHarm",
  "scam",
  "fake",
  "other",
] as const;

let nextId = 0;

class ReportDialog<S>
  extends MountedWidget<ReportDialogOptions<S>, ReportDialogState<S>>
  implements ReportDialogWidget<S>
{
  readonly #id = `calmlens-report-${this.server ? "server" : ++nextId}`;
  #open = false;
  #subject: S | undefined;
  #reason = "";
  #note = "";
  #error: { text: string; field?: "reason" | "note" } | undefined;
  #busy = false;
  #done = false;
  /** Tells a report still being sent that its form has gone. */
  #session = 0;

  constructor(root: HTMLElement, options: ReportDialogOptions<S>, layout?: PieceLayout) {
    super(root, "report", options, layout);
    this.#open = this.server && Boolean(options.open);
  }

  override mount(): this {
    super.mount();
    if (this.options.open) this.show();
    return this;
  }

  show(subject?: S): void {
    const dialog = this.#dialog;
    if (dialog?.open) return;
    this.#session++;
    this.#open = true;
    this.#subject = subject;
    this.#reason = "";
    this.#note = "";
    this.#error = undefined;
    this.#busy = false;
    this.#done = false;
    this.render();
    dialog?.showModal();
  }

  close(): void {
    if (this.destroyed) return;
    const dialog = this.#dialog;
    if (dialog) dialog.close();
    // The app's layout has the form with no dialog around it.
    else this.#closed();
  }

  #closed(): void {
    this.#session++;
    // Closing is only heard of later, when it may be open again.
    this.#open = Boolean(this.#dialog?.open);
    this.render();
    this.options.onClose?.();
  }

  setReason(reason: string): void {
    this.#reason = reason;
    this.#error = undefined;
    this.render();
  }

  setNote(note: string): void {
    this.#note = note;
    this.#error = undefined;
    this.render();
  }

  protected override optionsChanged(previous: ReportDialogOptions<S>): void {
    const { open } = this.options;
    if (open === previous.open) return;
    if (open) this.show();
    else if (previous.open) this.close();
  }

  override destroy(): void {
    this.#session++;
    super.destroy();
  }

  get #dialog() {
    return this.parts<HTMLDialogElement>("report-dialog")[0];
  }

  get #text(): ReportMessages {
    return mergeText(
      DEFAULT_REPORT_MESSAGES,
      resolveLocaleMessages("report", this.options.locale, this.options.messages),
    );
  }

  get #reasons(): readonly ReportReason[] {
    const text = this.#text;
    return (
      this.options.reasons ??
      REASONS.map((id) => ({ id, label: text[id], noteRequired: id === "other" }))
    );
  }

  #refuse(text: string, field: "reason" | "note"): void {
    this.#error = { text, field };
    this.render();
    this.root
      .querySelector<HTMLElement>(
        field === "note"
          ? '[data-cl-part="report-note"] textarea, [data-cl-piece="report-note"]'
          : `input[name="${this.#id}"]`,
      )
      ?.focus();
  }

  async submit(): Promise<void> {
    if (this.#busy) return;
    const text = this.#text;
    const reason = this.#reasons.find(({ id }) => id === this.#reason);
    const note = this.#note.trim();
    if (!reason) return this.#refuse(text.reasonRequired, "reason");
    if (reason.noteRequired && !note) return this.#refuse(text.noteRequired, "note");
    const session = this.#session;
    this.#busy = true;
    this.#error = undefined;
    this.render();
    try {
      await this.options.onReport?.({
        reason: reason.id,
        note,
        subject: this.#subject ?? this.options.subject,
      });
      if (session !== this.#session) return;
      this.#done = true;
    } catch (error) {
      this.options.onError?.(error);
      if (session !== this.#session) return;
      this.#error = { text: errorText(error, text.failed) };
    }
    this.#busy = false;
    this.render();
    if (this.#done)
      onceDrawn(this.layout, () =>
        // Thanks of the app's own may have only a button.
        (
          this.parts("report-title")[0] ??
          this.root.querySelector<HTMLElement>(`${partSelector("report-form")} button`)
        )?.focus(),
      );
  }

  get #noteRequired(): boolean {
    return Boolean(this.#reasons.find(({ id }) => id === this.#reason)?.noteRequired);
  }

  #describe(field: "reason" | "note") {
    return this.#error?.field === field ? `${this.#id}-error` : nothing;
  }

  #title(): TemplateResult {
    return html`<h2 id=${this.#id} data-cl-part="report-title">${this.#text.title}</h2>`;
  }

  #reasonInput(id: string): TemplateResult {
    return html`<input
      type="radio"
      name=${this.#id}
      value=${id}
      .checked=${live(this.#reason === id)}
      @change=${() => this.setReason(id)}
    />`;
  }

  #reasonTemplate({ id, label }: ReportReason): TemplateResult {
    return html`
      <label data-cl-part="report-reason">
        ${this.#reasonInput(id)}
        <span>${label}</span>
      </label>
    `;
  }

  /** The reasons, which have a name without their legend when they're a piece. */
  #reasonsTemplate(isPiece = false): TemplateResult {
    const { reasonLabel } = this.#text;
    return html`
      <fieldset
        data-cl-part="report-reasons"
        aria-label=${isPiece ? reasonLabel : nothing}
        aria-describedby=${this.#describe("reason")}
      >
        <legend>${reasonLabel}</legend>
        ${this.#reasons.map((reason) => this.#reasonTemplate(reason))}
      </fieldset>
    `;
  }

  get #noteLabel(): string {
    const text = this.#text;
    return this.#noteRequired ? text.note : text.noteOptional;
  }

  /** The note's box, which has its own name when it's a piece. */
  #noteBox(isPiece = false): TemplateResult {
    return html`<textarea
      data-cl-part=${isPiece ? "report-note" : nothing}
      aria-label=${isPiece ? this.#noteLabel : nothing}
      rows="3"
      maxlength=${this.options.noteMaxLength ?? 1000}
      aria-required=${this.#noteRequired ? "true" : nothing}
      aria-invalid=${this.#error?.field === "note" ? "true" : nothing}
      aria-describedby=${this.#describe("note")}
      .value=${live(this.#note)}
      @input=${(event: InputEvent) => this.setNote((event.currentTarget as HTMLTextAreaElement).value)}
    ></textarea>`;
  }

  #errorTemplate(): TemplateResult | typeof nothing {
    return errorTemplate({
      part: "report-error",
      id: `${this.#id}-error`,
      message: this.#error?.text,
    });
  }

  #cancelButton(): TemplateResult {
    return buttonTemplate({ label: this.#text.cancel, onClick: () => this.close() });
  }

  #submitButton(): TemplateResult {
    return buttonTemplate({
      label: this.#text.submit,
      variant: "primary",
      type: "submit",
      busy: this.#busy,
      icons: this.options.icons,
    });
  }

  #closeButton(): TemplateResult {
    return buttonTemplate({
      label: this.#text.close,
      variant: "primary",
      onClick: () => this.close(),
    });
  }

  #form(): TemplateResult {
    return html`
      <form
        data-cl-part="report-form"
        method=${this.server ? "dialog" : nothing}
        novalidate
        @submit=${(event: SubmitEvent) => {
          event.preventDefault();
          void this.submit();
        }}
      >
        ${this.#title()}
        ${this.#reasonsTemplate()}
        <label data-cl-part="report-note">
          <span>${this.#noteLabel}</span>
          ${this.#noteBox()}
        </label>
        ${this.#errorTemplate()}
        <div data-cl-part="report-actions">
          ${this.#cancelButton()}
          ${this.#submitButton()}
        </div>
      </form>
    `;
  }

  #thanks(): TemplateResult {
    const text = this.#text;
    return html`
      <div data-cl-part="report-form">
        <h2 id=${this.#id} data-cl-part="report-title" tabindex="-1">${text.thanksTitle}</h2>
        <p>${text.thanks}</p>
        <div data-cl-part="report-actions">${this.#closeButton()}</div>
      </div>
    `;
  }

  /** Only a script can open it as a modal, so the server draws one: over the page, on a backdrop. */
  get #isDrawnOpen(): boolean {
    return this.server && Boolean(this.options.open);
  }

  #dialogTemplate(): TemplateResult {
    return html`
      <dialog
        data-cl-part="report-dialog"
        ?open=${this.#isDrawnOpen}
        aria-labelledby=${this.#id}
        @close=${() => this.#closed()}
      >
        ${this.#done ? this.#thanks() : this.#form()}
      </dialog>
    `;
  }

  protected template(): TemplateResult {
    return html`
      ${this.#isDrawnOpen ? html`<div data-cl-part="report-backdrop"></div>` : nothing}
      ${this.#dialogTemplate()}
    `;
  }

  protected override piece(name: string, key?: unknown): TemplateResult | typeof nothing {
    if (name === "dialog") return this.#dialogTemplate();
    if (name === "close") return this.#closeButton();
    if (name === "thanks") return this.#done ? this.#thanks() : nothing;
    if (this.#done) return nothing;
    switch (name) {
      case "form":
        return this.#form();
      case "title":
        return this.#title();
      case "reasons":
        return this.#reasonsTemplate(true);
      case "reason":
        return this.#reasonTemplate(key as ReportReason);
      case "reason-input":
        return this.#reasonInput((key as ReportReason).id);
      case "note":
        return this.#noteBox(true);
      case "error":
        return this.#errorTemplate();
      case "cancel":
        return this.#cancelButton();
      case "submit":
        return this.#submitButton();
      default:
        return nothing;
    }
  }

  protected override snapshot(): ReportDialogState<S> {
    return {
      open: this.#open,
      subject: this.#subject ?? this.options.subject,
      reasons: this.#reasons,
      reason: this.#reason || undefined,
      note: this.#note,
      noteRequired: this.#noteRequired,
      busy: this.#busy,
      done: this.#done,
      error: this.#error?.text,
    };
  }
}

/** A dialog where someone says what's wrong with a post, a message or a person. */
export const createReportDialog = <S = unknown>(
  root: HTMLElement,
  options: ReportDialogOptions<S> = {},
  layout?: PieceLayout,
): ReportDialogWidget<S> => new ReportDialog<S>(root, options, layout).mount();

/** The dialog, closed or `open`, until it mounts. */
export const renderReportDialogPreview = <S = unknown>(
  options: ReportDialogOptions<S> = {},
): string => new ReportDialog<S>(ServerRoot.element(), options).html();

/** The dialog's parts as they're first shown, for a layout of the app's own. */
export const reportDialogPieces = <S = unknown>(
  options: ReportDialogOptions<S>,
): PiecesPreview<ReportDialogState<S>> =>
  new ReportDialog<S>(ServerRoot.element(), options).pieces();
