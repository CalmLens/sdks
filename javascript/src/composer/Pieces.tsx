"use client";

// The composer's pieces, for a layout of your own: `CalmLensComposer.Root` and what goes in it.
import type { ComposerAttachmentItem } from "../ui/composer/View";
import {
  COMPOSER_OPTION_NAMES,
  type ComposerOptions,
  type ComposerState,
  type ComposerWidget,
  createComposer,
  composerPieces as preview,
} from "../ui/composer/Widget";
import { createWidgetPieces } from "../ui/ReactPieces";
import { composerSheets } from "../ui/ReactStyleSheets";

export interface ComposerAttachmentProps {
  /** The attachment it's for. Inside a list that draws each one itself, it's that one. */
  attachment?: ComposerAttachmentItem;
}

type ComposerAction =
  "setValue" | "addFiles" | "removeAttachment" | "retryAttachment" | "submit" | "clear" | "focus";

export type UseCalmLensComposerResult = ComposerState & Pick<ComposerWidget, ComposerAction>;

const created = /* @__PURE__ */ (() => {
  const { Root, piece, list, useWidget } = createWidgetPieces<
    ComposerOptions,
    ComposerState,
    ComposerWidget,
    ComposerAction
  >({
    name: "composer",
    component: "CalmLensComposer",
    optionNames: COMPOSER_OPTION_NAMES,
    create: createComposer,
    preview,
    sheets: composerSheets,
    provide: (context) => ({
      projectId: context.projectId,
      uploaderId: context.uploaderId,
      token: context.token,
      getToken: context.getToken,
      tokenUrl: context.tokenUrl,
      baseUrl: context.baseUrl,
      cdnBaseUrl: context.cdnBaseUrl,
      createUploadClient: context.createClient,
      upload: context.upload,
    }),
    actions: [
      "setValue",
      "addFiles",
      "removeAttachment",
      "retryAttachment",
      "submit",
      "clear",
      "focus",
    ],
  });
  const ofAttachment = {
    own: ["attachment"] as const,
    keyOf: ({ attachment }: ComposerAttachmentProps) => {
      if (!attachment)
        throw new Error(
          "[calmlens] CalmLensComposer.Attachment needs an attachment, or Attachments around it",
        );
      return attachment.key;
    },
  };
  return {
    useWidget,
    pieces: {
      /** Runs the composer. It takes every option `CalmLensComposer` does, and your layout. */
      Root,
      /** The form. Put `Input` and `Submit` inside it. */
      Form: piece("form", "Form", "form"),
      /** Takes files dropped on it. */
      Box: piece("box", "Box", "div"),
      Input: piece("input", "Input", "textarea"),
      /** Chooses files to attach. */
      Attach: piece("attach", "Attach", "button"),
      /** The attached files. Its child can be a function that draws each one with `Attachment`. */
      Attachments: list<"ul", ComposerAttachmentItem>("attachments", "Attachments", "ul", {
        item: "attachment",
        items: ({ attachments }) => attachments,
        idOf: ({ key }) => key,
      }),
      Attachment: piece<"li", ComposerAttachmentProps>(
        "attachment",
        "Attachment",
        "li",
        ofAttachment,
      ),
      /** The file's picture, or an icon, and that it's uploading. */
      AttachmentPreview: piece<"span", ComposerAttachmentProps>(
        "attachment-preview",
        "AttachmentPreview",
        "span",
        ofAttachment,
      ),
      /** Why the file couldn't be uploaded. */
      AttachmentError: piece<"span", ComposerAttachmentProps>(
        "attachment-error",
        "AttachmentError",
        "span",
        ofAttachment,
      ),
      AttachmentRetry: piece<"button", ComposerAttachmentProps>(
        "attachment-retry",
        "AttachmentRetry",
        "button",
        ofAttachment,
      ),
      AttachmentRemove: piece<"button", ComposerAttachmentProps>(
        "attachment-remove",
        "AttachmentRemove",
        "button",
        ofAttachment,
      ),
      /** Says that files are uploading. */
      UploadStatus: piece("upload-status", "UploadStatus", "p"),
      Error: piece("error", "Error", "p"),
      /** Calls `onCancel`, and is hidden without it. */
      Cancel: piece("cancel", "Cancel", "button"),
      Submit: piece("submit", "Submit", "button"),
    },
  };
})();

export const composerPieces = /* @__PURE__ */ (() => created.pieces)();

/**
 * What the composer around it shows, and what can be done with it, for elements of your own. Use it
 * inside `CalmLensComposer.Root`.
 */
export const useCalmLensComposer = (): UseCalmLensComposerResult =>
  created.useWidget("useCalmLensComposer");
