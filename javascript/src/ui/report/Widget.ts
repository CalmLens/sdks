import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { MountedWidget, ServerRoot, type WidgetHandle, type WidgetLook } from "../MountedWidget";
import { buttonTemplate } from "../WidgetTemplates";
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
  "onReport",
  "onClose",
  "onError",
] as const satisfies readonly (keyof ReportDialogOptions)[];

export interface ReportDialogWidget<S = unknown> extends WidgetHandle<ReportDialogOptions<S>> {
  /** Opens an empty form, for `subject` when given. */
  show(subject?: S): void;
  close(): void;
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
  extends MountedWidget<ReportDialogOptions<S>>
  implements ReportDialogWidget<S>
{
  readonly #id = `calmlens-report-${this.server ? "server" : ++nextId}`;
  #subject: S | undefined;
  #reason = "";
  #note = "";
  #error: { text: string; field?: "reason" | "note" } | undefined;
  #busy = false;
  #done = false;
  /** Tells a report still being sent that its form has gone. */
  #session = 0;

  constructor(root: HTMLElement, options: ReportDialogOptions<S>) {
    super(root, "report", options);
  }

  override mount(): this {
    super.mount();
    if (this.options.open) this.show();
    return this;
  }

  show(subject?: S): void {
    const dialog = this.#dialog;
    if (!dialog || dialog.open) return;
    this.#session++;
    this.#subject = subject;
    this.#reason = "";
    this.#note = "";
    this.#error = undefined;
    this.#busy = false;
    this.#done = false;
    this.render();
    dialog.showModal();
  }

  close(): void {
    this.#dialog?.close();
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
    return this.root.querySelector("dialog");
  }

  get #text(): ReportMessages {
    return mergeText(DEFAULT_REPORT_MESSAGES, this.options.messages);
  }

  #reasons(text: ReportMessages): readonly ReportReason[] {
    return (
      this.options.reasons ??
      REASONS.map((id) => ({ id, label: text[id], noteRequired: id === "other" }))
    );
  }

  #refuse(text: string, field: "reason" | "note"): void {
    this.#error = { text, field };
    this.render();
    this.root
      .querySelector<HTMLElement>(field === "note" ? "textarea" : 'input[type="radio"]')
      ?.focus();
  }

  async #submit(): Promise<void> {
    if (this.#busy) return;
    const text = this.#text;
    const reason = this.#reasons(text).find(({ id }) => id === this.#reason);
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
    if (this.#done) this.root.querySelector<HTMLElement>("h2")?.focus();
  }

  #form(text: ReportMessages): TemplateResult {
    const reasons = this.#reasons(text);
    const noteRequired = reasons.find(({ id }) => id === this.#reason)?.noteRequired;
    const error = this.#error;
    const errorId = `${this.#id}-error`;
    const describe = (field: "reason" | "note") => (error?.field === field ? errorId : nothing);
    return html`
      <form
        data-cl-part="report-form"
        method=${this.server ? "dialog" : nothing}
        novalidate
        @submit=${(event: SubmitEvent) => {
          event.preventDefault();
          void this.#submit();
        }}
      >
        <h2 id=${this.#id} data-cl-part="report-title">${text.title}</h2>
        <fieldset data-cl-part="report-reasons" aria-describedby=${describe("reason")}>
          <legend>${text.reasonLabel}</legend>
          ${reasons.map(
            ({ id, label }) => html`
              <label data-cl-part="report-reason">
                <input
                  type="radio"
                  name=${this.#id}
                  value=${id}
                  .checked=${live(this.#reason === id)}
                  @change=${() => {
                    this.#reason = id;
                    this.#error = undefined;
                    this.render();
                  }}
                />
                <span>${label}</span>
              </label>
            `,
          )}
        </fieldset>
        <label data-cl-part="report-note">
          <span>${noteRequired ? text.note : text.noteOptional}</span>
          <textarea
            rows="3"
            maxlength=${this.options.noteMaxLength ?? 1000}
            aria-required=${noteRequired ? "true" : nothing}
            aria-invalid=${error?.field === "note" ? "true" : nothing}
            aria-describedby=${describe("note")}
            .value=${live(this.#note)}
            @input=${(event: InputEvent) => {
              this.#note = (event.currentTarget as HTMLTextAreaElement).value;
              if (!this.#error) return;
              this.#error = undefined;
              this.render();
            }}
          ></textarea>
        </label>
        ${error ? html`<p id=${errorId} data-cl-part="report-error" role="alert">${error.text}</p>` : nothing}
        <div data-cl-part="report-actions">
          ${buttonTemplate({ label: text.cancel, onClick: () => this.close() })}
          ${buttonTemplate({
            label: text.submit,
            variant: "primary",
            type: "submit",
            busy: this.#busy,
            icons: this.options.icons,
          })}
        </div>
      </form>
    `;
  }

  protected template(): TemplateResult {
    const text = this.#text;
    // Only a script can open it as a modal, so the server draws one: over the page, on a backdrop.
    const drawn = this.server && Boolean(this.options.open);
    return html`
      ${drawn ? html`<div data-cl-part="report-backdrop"></div>` : nothing}
      <dialog
        data-cl-part="report-dialog"
        ?open=${drawn}
        aria-labelledby=${this.#id}
        @close=${() => {
          this.#session++;
          this.options.onClose?.();
        }}
      >
        ${
          this.#done
            ? html`
              <div data-cl-part="report-form">
                <h2 id=${this.#id} data-cl-part="report-title" tabindex="-1">${text.thanksTitle}</h2>
                <p>${text.thanks}</p>
                <div data-cl-part="report-actions">
                  ${buttonTemplate({ label: text.close, variant: "primary", onClick: () => this.close() })}
                </div>
              </div>
            `
            : this.#form(text)
        }
      </dialog>
    `;
  }
}

/** A dialog where someone says what's wrong with a post, a message or a person. */
export const createReportDialog = <S = unknown>(
  root: HTMLElement,
  options: ReportDialogOptions<S> = {},
): ReportDialogWidget<S> => new ReportDialog<S>(root, options).mount();

/** The dialog, closed or `open`, until it mounts. */
export const renderReportDialogPreview = <S = unknown>(
  options: ReportDialogOptions<S> = {},
): string => new ReportDialog<S>(ServerRoot.element(), options).html();
