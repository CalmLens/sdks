// The uploader's `modal` option, which every binding draws: a button, and a `<dialog>` that has the
// uploader in it.

import { widgetButton } from "./Button";

const DIALOG = '[data-cl-part="modal-dialog"]';

/** The attributes of the dialog's parts. */
export const uploaderModalParts = {
  trigger: /* @__PURE__ */ widgetButton("primary", { part: "modal-trigger" }),
  close: /* @__PURE__ */ widgetButton("icon", { part: "modal-close" }),
  dialog: { "data-cl-part": "modal-dialog" },
  header: { "data-cl-part": "modal-header" },
  title: { "data-cl-part": "modal-title" },
} as const;

export const openUploaderDialog = (dialog: HTMLDialogElement | null | undefined): void => {
  if (!dialog || dialog.open) return;
  if (typeof dialog.showModal === "function") dialog.showModal();
  else dialog.setAttribute("open", "");
};

export const closeUploaderDialog = (dialog: HTMLDialogElement | null | undefined): void => {
  if (!dialog?.open) return;
  if (typeof dialog.close === "function") dialog.close();
  else dialog.removeAttribute("open");
};

/**
 * Where the uploader's own steps show: its dialog while that's open, as the page behind can't be
 * used then, or else the uploader itself.
 */
export const uploaderSurface = <E extends HTMLElement>(
  root: E | null | undefined,
): HTMLElement | null | undefined =>
  root?.querySelector<HTMLElement>(`:scope > ${DIALOG}[open]`) ?? root;

/** Moves focus to where files are chosen: the button that opens the dialog, while it's closed. */
export const focusUploader = (root: HTMLElement | null | undefined): void => {
  const dialog = root?.querySelector<HTMLDialogElement>(`:scope > ${DIALOG}`);
  const surface = uploaderSurface(root);
  const button =
    (dialog?.open || !dialog
      ? surface?.querySelector<HTMLElement>('[data-cl-part="dropzone-actions"] button')
      : undefined) ?? surface?.querySelector<HTMLElement>("button");
  (button ?? root)?.focus();
};
