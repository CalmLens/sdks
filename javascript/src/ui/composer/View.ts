import { widgetButton } from "../Button";
import { el } from "../Dom";
import { createIcon, createSpinner, type WidgetIcons } from "../Icons";

export interface ComposerAttachmentItem {
  key: string;
  file: Pick<File, "name" | "type">;
  stage: string;
  previewUrl?: string;
  busy?: boolean;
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
  focusKey?: string;
  onAddFiles: (files: File[]) => void;
  onRemove: (key: string) => void;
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

/** Renders the shared composer form DOM (box, auto-sizing textarea, attachments, actions, error). */
export function renderComposerView(props: ComposerViewProps): HTMLFormElement {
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

  const textarea = el("textarea", {
    "data-cl-part": "composer-input",
    rows,
    maxlength: maxLength,
    placeholder,
    "aria-label": label,
    required,
    disabled,
    "data-cl-focus": inputFocusKey,
  });
  if (rows !== 2) textarea.style.setProperty("--calmlens-composer-rows", String(rows));
  textarea.value = value;
  textarea.addEventListener("input", () => onInput(textarea.value, textarea));

  if (onPasteFiles) {
    textarea.addEventListener("paste", (event) => {
      if (disabled || busy) return;
      const files = Array.from(event.clipboardData?.files ?? []).filter(
        (file) => file.type.startsWith("image/") || file.type.startsWith("video/"),
      );
      if (!files.length) return;
      event.preventDefault();
      onPasteFiles(files);
    });
  }

  let attachmentListNode: HTMLElement | null = null;
  let attachmentNode: HTMLElement | null = null;
  if (attachments?.enabled) {
    const input = el("input", {
      type: "file",
      accept: attachments.accept,
      multiple: attachments.multiple,
      hidden: true,
      tabindex: -1,
      disabled: disabled || busy,
    });
    input.addEventListener("change", () => {
      const files = [...(input.files ?? [])];
      input.value = "";
      if (files.length) attachments.onAddFiles(files);
    });
    const uploading = attachments.items.some((item) => item.busy);
    const attachButton = attachments.canAdd
      ? el(
          "button",
          {
            ...widgetButton("bare", { part: "composer-attach" }),
            "aria-label": attachments.attachLabel,
            title: attachments.attachLabel,
            "data-cl-focus": attachments.focusKey,
            disabled: Boolean(disabled || busy || attachments.busy),
          },
          [attachments.busy ? createSpinner(icons) : createIcon("attach", icons)],
        )
      : null;
    attachButton?.addEventListener("click", () => input.click());

    attachmentListNode =
      attachments.items.length > 0
        ? el(
            "ul",
            { "data-cl-part": "composer-attachment-list" },
            attachments.items.map((item) => {
              const removeButton = el(
                "button",
                {
                  ...widgetButton("bare", { part: "composer-action" }),
                  "aria-label": attachments.removeLabel(item.file.name),
                  disabled: Boolean(disabled || busy),
                },
                [createIcon("remove", icons)],
              );
              removeButton.addEventListener("click", () => attachments.onRemove(item.key));
              return el(
                "li",
                {
                  "data-cl-part": "composer-attachment",
                  "data-cl-stage": item.stage,
                },
                [
                  el("span", { "data-cl-part": "composer-thumbnail" }, [
                    item.previewUrl
                      ? el("img", { src: item.previewUrl, alt: "", width: 48, height: 48 })
                      : createIcon(item.file.type.startsWith("video/") ? "video" : "image", icons),
                    item.busy && createSpinner(icons),
                  ]),
                  el(
                    "span",
                    {
                      "data-cl-part": "composer-filename",
                      title: item.file.name,
                      dir: "auto",
                    },
                    [item.file.name],
                  ),
                  item.error && el("span", { "data-cl-part": "composer-error" }, [item.error]),
                  removeButton,
                ],
              );
            }),
          )
        : null;

    attachmentNode = el("div", { "data-cl-part": "composer-attachments" }, [
      uploading && el("p", { "data-cl-part": "sr", role: "status" }, [attachments.uploadingLabel]),
      attachButton,
      input,
    ]);
  }

  const cancelButton =
    onCancel && cancelLabel
      ? el(
          "button",
          {
            ...widgetButton("outline"),
            disabled: Boolean(disabled || busy),
          },
          [cancelLabel],
        )
      : null;
  cancelButton?.addEventListener("click", onCancel!);

  const submitButton = el(
    "button",
    {
      ...widgetButton("primary", { type: "submit" }),
      disabled: Boolean(disabled || busy),
      "aria-busy": busy ? "true" : undefined,
      "aria-label": busy ? submittingLabel : undefined,
    },
    [
      busy ? el("span", { "aria-hidden": "true" }, [submitLabel]) : submitLabel,
      busy && createSpinner(icons),
    ],
  );

  const box = el("div", { "data-cl-part": "composer-box" }, [
    textarea,
    attachmentListNode,
    el("div", { "data-cl-part": "composer-footer" }, [
      attachmentNode,
      el("div", { "data-cl-part": "composer-buttons" }, [cancelButton, submitButton]),
    ]),
  ]);

  if (attachments?.enabled && !disabled && !busy) {
    const onDragOver = (event: DragEvent) => {
      event.preventDefault();
      box.setAttribute("data-cl-dragging", "");
    };
    box.addEventListener("dragenter", onDragOver);
    box.addEventListener("dragover", onDragOver);
    box.addEventListener("dragleave", (event) => {
      if (!box.contains(event.relatedTarget as Node | null))
        box.removeAttribute("data-cl-dragging");
    });
    box.addEventListener("drop", (event) => {
      event.preventDefault();
      box.removeAttribute("data-cl-dragging");
      const files = Array.from(event.dataTransfer?.files ?? []);
      if (files.length) attachments.onAddFiles(files);
    });
  }

  const errorNode = error
    ? el(
        "p",
        {
          "data-cl-part": "composer-error",
          role: "alert",
          tabindex: errorFocusKey ? -1 : undefined,
          "data-cl-focus": errorFocusKey,
        },
        [error],
      )
    : null;

  const form = el("form", { "data-cl-part": "composer", "aria-label": label }, [
    box,
    errorNode,
    afterError,
  ]);

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    onSubmit();
  });

  textarea.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.isComposing) {
      event.preventDefault();
      form.requestSubmit();
    } else if (event.key === "Escape" && onCancel) {
      event.preventDefault();
      onCancel();
    }
  });

  return form;
}
