import { html, nothing, render, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { repeat } from "lit-html/directives/repeat.js";
import { extractDroppedFiles, handleFileDragOver, hasDroppedFiles } from "../DragDrop";
import { type IconName, iconPath, type WidgetIcons } from "../Icons";
import { isSafeMediaUrl } from "../SafeUrl";
import { isFileAccepted } from "../UploadController";

export interface ComposerAttachmentItem {
  key: string;
  file: Pick<File, "name" | "type">;
  stage: string;
  previewUrl?: string;
  busy?: boolean;
  progress?: number | null;
  canRetry?: boolean;
  error?: string;
}

export interface ComposerViewAttachments {
  enabled: boolean;
  items: readonly ComposerAttachmentItem[];
  canAdd: boolean;
  busy?: boolean;
  accept?: string;
  multiple?: boolean;
  attachLabel: string;
  uploadingLabel: string;
  removeLabel: (name: string) => string;
  retryLabel?: (name: string) => string;
  focusKey?: string;
  onAddFiles: (files: File[]) => void;
  onRemove: (key: string) => void;
  onRetry?: (key: string) => void;
  onDirectoryDropped?: () => void;
}

export interface ComposerViewProps {
  value: string;
  label: string;
  placeholder?: string;
  rows?: number;
  maxLength?: number;
  required?: boolean;
  disabled?: boolean;
  busy?: boolean;
  submitLabel: string;
  submittingLabel: string;
  cancelLabel?: string;
  error?: string;
  errorId?: string;
  icons?: WidgetIcons;
  attachments?: ComposerViewAttachments;
  afterError?: Node | false | null;
  inputFocusKey?: string;
  errorFocusKey?: string;
  partPrefix?: "composer" | "comments";
  onInput: (value: string, textarea: HTMLTextAreaElement) => void;
  onSubmit: () => void;
  onCancel?: () => void;
  onPasteFiles?: (files: File[]) => void;
}

const iconTemplate = (
  name: IconName,
  icons?: WidgetIcons,
  part?: string,
  size = 18,
): TemplateResult => html`
  <svg
    data-cl-part=${part ?? nothing}
    width=${size}
    height=${size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d=${iconPath(name, icons)} />
  </svg>
`;

const spinnerTemplate = (icons?: WidgetIcons): TemplateResult =>
  iconTemplate("spinner", icons, "spinner");

const attachmentTemplate = (
  item: ComposerAttachmentItem,
  attachments: ComposerViewAttachments,
  props: ComposerViewProps,
): TemplateResult => {
  const safePreview =
    item.previewUrl && isSafeMediaUrl(item.previewUrl) ? item.previewUrl : undefined;
  const fallbackIcon: IconName = item.file.type.startsWith("video/") ? "video" : "image";
  const showRetry = Boolean(item.canRetry && attachments.onRetry);
  const retryLabel = attachments.retryLabel?.(item.file.name) ?? `Retry ${item.file.name}`;
  const removeButton = html`
    <button
      type="button"
      data-cl-button="bare"
      data-cl-part="composer-action"
      aria-label=${attachments.removeLabel(item.file.name)}
      ?disabled=${Boolean(props.disabled || props.busy)}
      @click=${() => attachments.onRemove(item.key)}
    >
      ${iconTemplate("remove", props.icons)}
    </button>
  `;

  return html`
    <li data-cl-part="composer-attachment" data-cl-stage=${item.stage}>
      <span data-cl-part="composer-thumbnail">
        ${
          safePreview
            ? html`<img src=${safePreview} alt="" width="48" height="48" />`
            : iconTemplate(fallbackIcon, props.icons)
        }
        ${item.busy ? spinnerTemplate(props.icons) : nothing}
      </span>
      <span data-cl-part="composer-filename" title=${item.file.name} dir="auto">${item.file.name}</span>
      ${
        showRetry
          ? html`
            <span data-cl-part="composer-attachment-actions">
              <button
                type="button"
                data-cl-button="bare"
                data-cl-part="composer-action"
                aria-label=${retryLabel}
                ?disabled=${Boolean(props.disabled || props.busy)}
                @click=${() => attachments.onRetry?.(item.key)}
              >
                ${iconTemplate("retry", props.icons)}
              </button>
              ${removeButton}
            </span>
          `
          : removeButton
      }
      ${
        item.error
          ? html`<span data-cl-part="composer-error">${
              item.stage === "failed"
                ? iconTemplate("error", props.icons, "status-icon", 14)
                : nothing
            }<span>${item.error}</span></span>`
          : nothing
      }
    </li>
  `;
};

/** Returns the shared `lit-html` composer form template (textarea, attachments, actions, error). */
export function composerTemplate(
  props: ComposerViewProps,
  extraAfterError?: TemplateResult,
): TemplateResult {
  const {
    value,
    label,
    placeholder,
    rows = 3,
    maxLength,
    required,
    disabled,
    busy,
    submitLabel,
    submittingLabel,
    cancelLabel,
    error,
    errorId = "calmlens-composer-error",
    icons,
    attachments,
    afterError,
    inputFocusKey,
    errorFocusKey,
    onInput,
    onSubmit,
    onCancel,
    onPasteFiles,
  } = props;

  const dragDisabled = !attachments?.enabled || Boolean(disabled || busy);
  const uploading = Boolean(attachments?.items.some((item) => item.busy));

  const onDragOver = (event: DragEvent) => {
    if (!handleFileDragOver(event, dragDisabled)) return;
    (event.currentTarget as HTMLElement).setAttribute("data-cl-dragging", "");
  };

  const onDragLeave = (event: DragEvent) => {
    const box = event.currentTarget as HTMLElement;
    if (!box.contains(event.relatedTarget as Node | null)) {
      box.removeAttribute("data-cl-dragging");
    }
  };

  const onDrop = (event: DragEvent) => {
    if (dragDisabled || !hasDroppedFiles(event.dataTransfer)) return;
    event.preventDefault();
    (event.currentTarget as HTMLElement).removeAttribute("data-cl-dragging");
    const { files, hasDirectory } = extractDroppedFiles(event.dataTransfer);
    if (hasDirectory) attachments?.onDirectoryDropped?.();
    if (files.length) attachments?.onAddFiles(files);
  };

  const onPaste = onPasteFiles
    ? (event: ClipboardEvent) => {
        if (disabled || busy) return;
        const pasted = Array.from(event.clipboardData?.files ?? []);
        const files = pasted.filter((file) =>
          attachments?.accept
            ? isFileAccepted(file, attachments.accept)
            : file.type.startsWith("image/") || file.type.startsWith("video/"),
        );
        if (!files.length) return;
        event.preventDefault();
        onPasteFiles(files);
      }
    : undefined;

  const onTextareaKeyDown = (event: KeyboardEvent) => {
    const target = event.currentTarget as HTMLTextAreaElement;
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.isComposing) {
      event.preventDefault();
      target.form?.requestSubmit();
    } else if (event.key === "Escape" && onCancel) {
      event.preventDefault();
      onCancel();
    }
  };

  return html`
    <form
      data-cl-part="composer"
      aria-label=${label}
      @submit=${(event: SubmitEvent) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <div
        data-cl-part="composer-box"
        @dragenter=${onDragOver}
        @dragover=${onDragOver}
        @dragleave=${onDragLeave}
        @drop=${onDrop}
      >
        <textarea
          data-cl-part="composer-input"
          rows=${rows}
          style=${rows > 8 ? `--calmlens-composer-rows:${rows}` : nothing}
          maxlength=${maxLength ?? nothing}
          placeholder=${placeholder ?? nothing}
          aria-label=${label}
          aria-invalid=${error ? "true" : nothing}
          aria-describedby=${error ? errorId : nothing}
          ?required=${Boolean(required)}
          ?disabled=${Boolean(disabled)}
          data-cl-focus=${inputFocusKey ?? nothing}
          .value=${live(value)}
          @input=${(event: InputEvent) => {
            const textarea = event.currentTarget as HTMLTextAreaElement;
            onInput(textarea.value, textarea);
          }}
          @paste=${onPaste ?? nothing}
          @keydown=${onTextareaKeyDown}
        ></textarea>
        ${
          attachments?.enabled && attachments.items.length > 0
            ? html`
              <ul data-cl-part="composer-attachment-list">
                ${repeat(
                  attachments.items,
                  (item) => item.key,
                  (item) => attachmentTemplate(item, attachments, props),
                )}
              </ul>
            `
            : nothing
        }
        <div data-cl-part="composer-footer">
          ${
            attachments?.enabled
              ? html`
                <div data-cl-part="composer-attachments">
                  ${
                    uploading
                      ? html`<p data-cl-part="sr" role="status">${attachments.uploadingLabel}</p>`
                      : nothing
                  }
                  ${
                    attachments.canAdd
                      ? html`
                        <button
                          type="button"
                          data-cl-button="bare"
                          data-cl-part="composer-attach"
                          aria-label=${attachments.attachLabel}
                          title=${attachments.attachLabel}
                          data-cl-focus=${attachments.focusKey ?? nothing}
                          ?disabled=${Boolean(disabled || busy || attachments.busy)}
                          @click=${(event: MouseEvent) => {
                            const container = (event.currentTarget as HTMLElement).closest(
                              '[data-cl-part="composer-attachments"]',
                            );
                            container
                              ?.querySelector<HTMLInputElement>('input[type="file"]')
                              ?.click();
                          }}
                        >
                          ${
                            attachments.busy
                              ? spinnerTemplate(icons)
                              : iconTemplate("attach", icons)
                          }
                        </button>
                      `
                      : nothing
                  }
                  <input
                    type="file"
                    accept=${attachments.accept ?? nothing}
                    ?multiple=${Boolean(attachments.multiple)}
                    hidden
                    tabindex="-1"
                    ?disabled=${Boolean(disabled || busy)}
                    @change=${(event: Event) => {
                      const input = event.currentTarget as HTMLInputElement;
                      const files = [...(input.files ?? [])];
                      input.value = "";
                      if (files.length) attachments.onAddFiles(files);
                    }}
                  />
                </div>
              `
              : nothing
          }
          <div data-cl-part="composer-buttons">
            ${
              onCancel && cancelLabel
                ? html`
                <button
                    type="button"
                    data-cl-button="outline"
                    ?disabled=${Boolean(disabled || busy)}
                    @click=${() => onCancel()}
                  >${cancelLabel}</button>
                `
                : nothing
            }
            <button
              type="submit"
              data-cl-button="primary"
              ?disabled=${Boolean(disabled || busy)}
              aria-busy=${busy ? "true" : nothing}
              aria-label=${busy ? submittingLabel : nothing}
            >${busy ? html`<span aria-hidden="true">${submitLabel}</span>` : submitLabel}${busy ? spinnerTemplate(icons) : nothing}</button>
          </div>
        </div>
      </div>
      ${
        error
          ? html`<p
            id=${errorId}
            data-cl-part="composer-error"
            role="alert"
            tabindex=${errorFocusKey ? -1 : nothing}
            data-cl-focus=${errorFocusKey ?? nothing}
          >${error}</p>`
          : nothing
      }
      ${afterError || nothing}
      ${extraAfterError ?? nothing}
    </form>
  `;
}

/** Renders the shared composer form DOM (box, auto-sizing textarea, attachments, actions, error). */
export function renderComposerView(props: ComposerViewProps): HTMLFormElement {
  const host = document.createElement("div");
  render(composerTemplate(props), host);
  return host.firstElementChild as HTMLFormElement;
}
