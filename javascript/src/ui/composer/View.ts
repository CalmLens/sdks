import { html, nothing, render, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { repeat } from "lit-html/directives/repeat.js";
import { extractDroppedFiles, handleFileDragOver, hasDroppedFiles } from "../DragDrop";
import { isFileAccepted, toInputAccept } from "../FileAccept";
import type { IconName, WidgetIcons } from "../Icons";
import { isSafeMediaUrl } from "../SafeUrl";
import { templateHtml } from "../ServerHtml";
import { buttonTemplate, errorTemplate, iconTemplate, spinnerTemplate } from "../WidgetTemplates";
import { type ComposerMessages, formatComposerMessage, resolveComposerMessages } from "./Messages";
import type { ComposerOptions } from "./Widget";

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
  submitOnEnter?: boolean;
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

const DEFAULT_ERROR_ID = "calmlens-composer-error";

type AttachmentTemplate = (
  item: ComposerAttachmentItem,
  props: ComposerViewProps,
  attachments: ComposerViewAttachments,
) => TemplateResult | typeof nothing;

const previewTemplate: AttachmentTemplate = (item, { icons }) => {
  const safePreview =
    item.previewUrl && isSafeMediaUrl(item.previewUrl) ? item.previewUrl : undefined;
  const fallbackIcon: IconName = item.file.type.startsWith("video/") ? "video" : "image";
  return html`
    <span data-cl-part="composer-thumbnail">
      ${
        safePreview
          ? html`<img src=${safePreview} alt="" width="48" height="48" />`
          : iconTemplate(fallbackIcon, icons)
      }
      ${item.busy ? spinnerTemplate(icons) : nothing}
    </span>
  `;
};

const attachmentButton = (
  props: ComposerViewProps,
  icon: IconName,
  label: string,
  onClick: () => void,
): TemplateResult => html`
  <button
    type="button"
    data-cl-button="bare"
    data-cl-part="composer-action"
    aria-label=${label}
    ?disabled=${Boolean(props.disabled || props.busy)}
    @click=${onClick}
  >
    ${iconTemplate(icon, props.icons)}
  </button>
`;

const removeTemplate: AttachmentTemplate = (item, props, attachments) =>
  attachmentButton(props, "remove", attachments.removeLabel(item.file.name), () =>
    attachments.onRemove(item.key),
  );

const retryTemplate: AttachmentTemplate = (item, props, attachments) =>
  item.canRetry && attachments.onRetry
    ? attachmentButton(
        props,
        "retry",
        attachments.retryLabel?.(item.file.name) ?? `Retry ${item.file.name}`,
        () => attachments.onRetry?.(item.key),
      )
    : nothing;

const attachmentErrorTemplate: AttachmentTemplate = (item, { icons }) =>
  item.error
    ? html`<span data-cl-part="composer-error">${
        item.stage === "failed" ? iconTemplate("error", icons, "status-icon", 14) : nothing
      }<span>${item.error}</span></span>`
    : nothing;

const attachmentTemplate: AttachmentTemplate = (item, props, attachments) => {
  const retry = retryTemplate(item, props, attachments);
  const remove = removeTemplate(item, props, attachments);
  return html`
    <li data-cl-part="composer-attachment" data-cl-stage=${item.stage}>
      ${previewTemplate(item, props, attachments)}
      <span data-cl-part="composer-filename" title=${item.file.name} dir="auto">${item.file.name}</span>
      ${
        retry === nothing
          ? remove
          : html`<span data-cl-part="composer-attachment-actions">${retry}${remove}</span>`
      }
      ${attachmentErrorTemplate(item, props, attachments)}
    </li>
  `;
};

const attachmentsTemplate = (props: ComposerViewProps): TemplateResult | typeof nothing => {
  const { attachments } = props;
  return attachments?.enabled && attachments.items.length > 0
    ? html`
      <ul data-cl-part="composer-attachment-list">
        ${repeat(
          attachments.items,
          (item) => item.key,
          (item) => attachmentTemplate(item, props, attachments),
        )}
      </ul>
    `
    : nothing;
};

const formTemplate = (
  { label, onSubmit }: ComposerViewProps,
  content: unknown,
): TemplateResult => html`
  <form
    data-cl-part="composer"
    aria-label=${label}
    @submit=${(event: SubmitEvent) => {
      event.preventDefault();
      onSubmit();
    }}
  >${content}</form>
`;

/** The box around the text, which files can be dropped on. */
const boxTemplate = (props: ComposerViewProps, content: unknown): TemplateResult => {
  const { attachments } = props;
  const dragDisabled = !attachments?.enabled || Boolean(props.disabled || props.busy);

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

  return html`
    <div
      data-cl-part="composer-box"
      @dragenter=${onDragOver}
      @dragover=${onDragOver}
      @dragleave=${onDragLeave}
      @drop=${onDrop}
    >${content}</div>
  `;
};

const inputTemplate = (props: ComposerViewProps): TemplateResult => {
  const { rows = 3, disabled, busy, error, attachments, onCancel, onPasteFiles } = props;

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

  const onKeyDown = (event: KeyboardEvent) => {
    const target = event.currentTarget as HTMLTextAreaElement;
    // A phone's keyboard has no Shift+Enter, so its Enter key always starts a new line.
    const enterSubmits =
      props.submitOnEnter &&
      !event.shiftKey &&
      !target.ownerDocument.defaultView?.matchMedia?.("(pointer: coarse)").matches;
    if (
      event.key === "Enter" &&
      (event.ctrlKey || event.metaKey || enterSubmits) &&
      !event.isComposing
    ) {
      event.preventDefault();
      target.form?.requestSubmit();
    } else if (event.key === "Escape" && onCancel) {
      event.preventDefault();
      onCancel();
    }
  };

  return html`
    <textarea
      data-cl-part="composer-input"
      dir="auto"
      rows=${rows}
      style=${rows > 8 ? `--calmlens-composer-rows:${rows}` : nothing}
      maxlength=${props.maxLength ?? nothing}
      placeholder=${props.placeholder ?? nothing}
      aria-label=${props.label}
      aria-invalid=${error ? "true" : nothing}
      aria-describedby=${error ? (props.errorId ?? DEFAULT_ERROR_ID) : nothing}
      ?required=${Boolean(props.required)}
      ?disabled=${Boolean(disabled)}
      data-cl-focus=${props.inputFocusKey ?? nothing}
      .value=${live(props.value)}
      @input=${(event: InputEvent) => {
        const textarea = event.currentTarget as HTMLTextAreaElement;
        props.onInput(textarea.value, textarea);
      }}
      @paste=${onPaste ?? nothing}
      @keydown=${onKeyDown}
    ></textarea>
  `;
};

/** Says files are uploading. */
const uploadStatusTemplate = ({
  attachments,
}: ComposerViewProps): TemplateResult | typeof nothing =>
  attachments?.enabled && attachments.items.some((item) => item.busy)
    ? html`<p data-cl-part="sr" role="status">${attachments.uploadingLabel}</p>`
    : nothing;

const attachTemplate = (props: ComposerViewProps): TemplateResult | typeof nothing => {
  const { attachments, disabled, busy, icons } = props;
  if (!attachments?.enabled || !attachments.canAdd) return nothing;
  return html`
    <button
      type="button"
      data-cl-button="bare"
      data-cl-part="composer-attach"
      aria-label=${attachments.attachLabel}
      title=${attachments.attachLabel}
      data-cl-focus=${attachments.focusKey ?? nothing}
      ?disabled=${Boolean(disabled || busy || attachments.busy)}
      @click=${(event: MouseEvent) => {
        const button = event.currentTarget as HTMLElement;
        const container = button.closest('[data-cl-part="composer-attachments"]');
        const field = container?.querySelector<HTMLInputElement>('input[type="file"]');
        if (field) {
          field.click();
          return;
        }
        // A button the app placed has no field beside it.
        const input = button.ownerDocument.createElement("input");
        input.type = "file";
        input.multiple = Boolean(attachments.multiple);
        input.accept = toInputAccept(attachments.accept) ?? "";
        input.addEventListener("change", () => attachments.onAddFiles([...(input.files ?? [])]));
        input.click();
      }}
    >
      ${attachments.busy ? spinnerTemplate(icons) : iconTemplate("attach", icons)}
    </button>
  `;
};

const cancelTemplate = ({
  cancelLabel,
  disabled,
  busy,
  onCancel,
}: ComposerViewProps): TemplateResult | typeof nothing =>
  onCancel && cancelLabel
    ? html`
      <button
        type="button"
        data-cl-button="outline"
        ?disabled=${Boolean(disabled || busy)}
        @click=${() => onCancel()}
      >${cancelLabel}</button>
    `
    : nothing;

const submitTemplate = (props: ComposerViewProps): TemplateResult =>
  buttonTemplate({
    label: props.submitLabel,
    busyLabel: props.submittingLabel,
    variant: "primary",
    type: "submit",
    busy: Boolean(props.busy),
    disabled: Boolean(props.disabled || props.busy),
    icons: props.icons,
  });

const composerErrorTemplate = (props: ComposerViewProps): TemplateResult | typeof nothing =>
  errorTemplate({
    part: "composer-error",
    id: props.errorId ?? DEFAULT_ERROR_ID,
    message: props.error,
    focusKey: props.errorFocusKey,
  });

/** Returns the shared `lit-html` composer form template (textarea, attachments, actions, error). */
export function composerTemplate(
  props: ComposerViewProps,
  extraAfterError?: TemplateResult,
): TemplateResult {
  const { attachments, disabled, busy, afterError } = props;
  const box = html`
    ${inputTemplate(props)}
    ${attachmentsTemplate(props)}
    <div data-cl-part="composer-footer">
      ${
        attachments?.enabled
          ? html`
            <div data-cl-part="composer-attachments">
              ${uploadStatusTemplate(props)}
              ${attachTemplate(props)}
              <input
                type="file"
                accept=${toInputAccept(attachments.accept) ?? nothing}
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
        ${cancelTemplate(props)}
        ${submitTemplate(props)}
      </div>
    </div>
  `;
  return formTemplate(
    props,
    html`
      ${boxTemplate(props, box)}
      ${composerErrorTemplate(props)}
      ${afterError || nothing}
      ${extraAfterError ?? nothing}
    `,
  );
}

/** One part of the composer. `key` is the attachment's, for a part each of them has. */
export const composerPart = (
  name: string,
  props: ComposerViewProps,
  key?: unknown,
): TemplateResult | typeof nothing => {
  switch (name) {
    case "form":
      return formTemplate(props, nothing);
    case "box":
      return boxTemplate(props, nothing);
    case "input":
      return inputTemplate(props);
    case "attach":
      return attachTemplate(props);
    case "attachments":
      return attachmentsTemplate(props);
    case "upload-status":
      return uploadStatusTemplate(props);
    case "error":
      return composerErrorTemplate(props);
    case "cancel":
      return cancelTemplate(props);
    case "submit":
      return submitTemplate(props);
  }
  const { attachments } = props;
  const item = attachments?.items.find((other) => other.key === key);
  if (!attachments || !item) return nothing;
  switch (name) {
    case "attachment":
      return attachmentTemplate(item, props, attachments);
    case "attachment-preview":
      return previewTemplate(item, props, attachments);
    case "attachment-error":
      return attachmentErrorTemplate(item, props, attachments);
    case "attachment-retry":
      return retryTemplate(item, props, attachments);
    case "attachment-remove":
      return removeTemplate(item, props, attachments);
    default:
      return nothing;
  }
};

/** Renders the shared composer form DOM (box, auto-sizing textarea, attachments, actions, error). */
export function renderComposerView(props: ComposerViewProps): HTMLFormElement {
  const host = document.createElement("div");
  render(composerTemplate(props), host);
  return host.firstElementChild as HTMLFormElement;
}

export const DEFAULT_ACCEPT = "image/*,video/*";

/** What a composer shows from its options alone, whatever has been written or attached. */
export const composerOptionProps = (o: ComposerOptions, m: ComposerMessages) => ({
  label: o.label ?? m.label,
  placeholder: o.placeholder ?? m.placeholder,
  rows: o.rows ?? 3,
  maxLength: o.maxLength,
  submitOnEnter: o.submitOnEnter,
  disabled: o.disabled,
  submitLabel: o.submitLabel ?? m.submit,
  submittingLabel: m.submitting,
  cancelLabel: o.cancelLabel ?? (o.onCancel ? m.cancel : undefined),
  icons: o.icons,
});

export const composerAttachmentProps = (o: ComposerOptions, m: ComposerMessages) => ({
  enabled: true,
  accept: o.accept ?? DEFAULT_ACCEPT,
  multiple: o.multiple ?? Boolean(o.startAttachments),
  attachLabel: m.attach,
  uploadingLabel: m.attachmentUploading,
  removeLabel: (name: string) => formatComposerMessage(m.attachmentRemove, { name }),
  retryLabel: (name: string) => formatComposerMessage(m.attachmentRetry, { name }),
});

/** The empty composer until it mounts. It's inert, as nothing can submit it yet. */
export const composerPreviewHtml = (options: ComposerOptions = {}): string => {
  const m = resolveComposerMessages(options.messages);
  const ignore = () => {};
  const attachments = composerAttachmentProps(options, m);
  return templateHtml(
    composerTemplate({
      ...composerOptionProps(options, m),
      value: options.value ?? options.defaultValue ?? "",
      attachments:
        options.attachments === false
          ? undefined
          : {
              ...attachments,
              items: [],
              canAdd: !attachments.multiple || (options.maxFiles ?? 10) > 0,
              onAddFiles: ignore,
              onRemove: ignore,
            },
      onInput: ignore,
      onSubmit: ignore,
      onCancel: options.onCancel && ignore,
    }),
  ).replace("<form", "<form inert");
};
