"use client";

// The uploader's pieces, for a layout of your own: `CalmLensUploader.Root` and what goes in it.
import {
  type CSSProperties,
  type ForwardRefExoticComponent,
  forwardRef,
  type HTMLAttributes,
  type ReactNode,
  type RefAttributes,
  useMemo,
} from "react";
import type { UploaderProps, UploadItem, UseCalmLensUploadResult } from "../ui/BrowserUpload";
import { createNativePieces } from "../ui/NativePieces";
import { assignRef, type StyleOptions } from "../ui/ReactProps";
import { uploaderSheets } from "../ui/ReactStyleSheets";
import { WidgetStyles } from "../ui/ReactStyles";
import type { UploadFile } from "../ui/UploadController";
import * as parts from "./Parts";

export type CalmLensUploaderRootProps<F extends UploadFile = File> = UploaderProps<F> &
  StyleOptions &
  Omit<HTMLAttributes<HTMLDivElement>, keyof UploaderProps<F>> & {
    className?: string;
    style?: CSSProperties;
    children?: ReactNode;
  };

export interface UploaderItemProps {
  /** The file it's for. Inside a list that draws each file itself, it's that one. */
  item?: UploadItem<File>;
}

export interface UseCalmLensUploaderResult extends UseCalmLensUploadResult<File> {
  /** Whether files are being dragged over `Dropzone`. */
  dragging: boolean;
  disabled: boolean;
  /** Whether there's room for more: an uploader for one file has none once it's chosen. */
  hasRoom: boolean;
  /** The largest file it takes, in words, when there's a limit. */
  hint?: string;
  /** Why it didn't take some files, in words, such as there being too many. */
  noticeMessage?: string;
  /** Opens the file picker, from a click or a key press. */
  openPicker(): void;
  /** Opens the camera on phones, and the file picker elsewhere. */
  openCamera(): void;
}

const created = /* @__PURE__ */ (() => {
  const { Provider, useRoot, piece, list } = createNativePieces<parts.Uploader>("CalmLensUploader");

  const Root = forwardRef<HTMLDivElement, CalmLensUploaderRootProps>(function Root(
    { unstyled, styleNonce, children, ...props },
    ref,
  ) {
    const { root, domProps, uploader, inputs } = parts.useUploader(props);
    const attach = useMemo(
      () => (node: HTMLDivElement | null) => {
        root.current = node;
        assignRef(ref, node);
      },
      [root, ref],
    );
    return (
      <Provider value={uploader}>
        <WidgetStyles sheets={uploaderSheets} unstyled={unstyled} nonce={styleNonce} />
        <div {...domProps} ref={attach} data-cl-widget="uploader" data-cl-composed="">
          {parts.inDialog(
            uploader,
            <>
              {children}
              {inputs(true)}
            </>,
          )}
        </div>
      </Provider>
    );
  }) as ForwardRefExoticComponent<CalmLensUploaderRootProps & RefAttributes<HTMLDivElement>>;
  Root.displayName = "CalmLensUploader.Root";

  type ItemPart = typeof parts.item | typeof parts.fileStatus;
  const itemPiece = <T extends "button" | "li" | "p" | "progress" | "span">(
    label: string,
    tag: T,
    part: ItemPart,
  ) =>
    piece<T, UploaderItemProps>(
      label,
      tag,
      (uploader, { item }) => {
        if (!item)
          throw new Error(
            `[calmlens] CalmLensUploader.${label} needs an item, or a List around it`,
          );
        return part(uploader, item);
      },
      ["item"],
    );

  return {
    useRoot,
    pieces: {
      /**
       * Runs the uploader. It takes every option `CalmLensUploader` does, and your layout. The step
       * that crops an image shows in it, in place of your layout.
       */
      Root,
      /** Takes files that are dropped, pasted or, with a click, picked, while there's room for more. */
      Dropzone: piece("Dropzone", "div", parts.dropzone),
      /** Opens the file picker. */
      Choose: piece("Choose", "button", parts.choose),
      /** Opens the camera on phones. */
      Camera: piece("Camera", "button", parts.camera),
      /** The largest file it takes, when there's a limit. */
      Hint: piece("Hint", "p", parts.hint),
      /** Why it didn't take some files, such as there being too many. */
      Notice: piece("Notice", "p", parts.notice),
      /** The files, once there are some. Its child can be a function that draws each with `Item`. */
      List: list<"ul", UploadItem<File>>("List", "ul", parts.files, {
        item: "item",
        items: ({ upload }) => upload.items,
        idOf: ({ key }) => key,
      }),
      Item: itemPiece("Item", "li", parts.item),
      /** A picture of the file, or an icon for its type. */
      Thumbnail: itemPiece("Thumbnail", "span", parts.thumbnail),
      Name: itemPiece("Name", "span", parts.fileName),
      Size: itemPiece("Size", "span", parts.size),
      /** A progress bar, while the file uploads and is checked. */
      Progress: itemPiece("Progress", "progress", parts.progress),
      /** How the upload is going, then what was decided. */
      Status: itemPiece("Status", "p", parts.fileStatus),
      /** Uploads or checks the file again, when that can help. */
      Retry: itemPiece("Retry", "button", parts.retry),
      /** Cancels an upload that's still running, and takes any other file off the list. */
      Remove: itemPiece("Remove", "button", parts.remove),
    },
  };
})();

export const uploaderPieces = /* @__PURE__ */ (() => created.pieces)();

/**
 * The uploader's files and what can be done with them, for elements of your own. Use it inside
 * `CalmLensUploader.Root`. `useCalmLensUpload` is for a screen with no pieces at all.
 */
export const useCalmLensUploader = (): UseCalmLensUploaderResult => {
  const { upload, view, dragging, disabled, openPicker, openCamera } =
    created.useRoot("useCalmLensUploader");
  const { showDropzone, hint, notice } = view;
  return useMemo(
    () => ({
      ...upload,
      dragging,
      disabled: Boolean(disabled),
      hasRoom: showDropzone,
      hint,
      noticeMessage: notice,
      openPicker,
      openCamera,
    }),
    [upload, dragging, disabled, showDropzone, hint, notice, openPicker, openCamera],
  );
};
