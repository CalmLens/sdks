"use client";

import { type CSSProperties, forwardRef, type HTMLAttributes, useImperativeHandle } from "react";
import type { UploaderProps } from "../ui/BrowserUpload";
import { drawPart } from "../ui/NativePieces";
import type { StyleOptions } from "../ui/ReactProps";
import { uploaderSheets } from "../ui/ReactStyleSheets";
import { WidgetStyles } from "../ui/ReactStyles";
import { WidgetErrorBoundary } from "../ui/ReactWidget";
import type { UploadController, UploadFile } from "../ui/UploadController";
import { dropzone, files, useUploader } from "./Parts";
import { uploaderPieces } from "./Pieces";

export interface CalmLensUploaderHandle<F extends UploadFile = UploadFile> {
  readonly element: HTMLDivElement | null;
  readonly controller: UploadController<F>;
  openPicker(): void;
  openCamera(): void;
  start(): void;
  clear(): void;
  focus(): void;
}

export type CalmLensUploaderProps<F extends UploadFile = File> = UploaderProps<F> &
  StyleOptions &
  Omit<HTMLAttributes<HTMLDivElement>, "children" | keyof UploaderProps<F>> & {
    className?: string;
    style?: CSSProperties;
  };

/** The uploader with its own layout. */
const StyledUploader = /* @__PURE__ */ forwardRef<
  CalmLensUploaderHandle<File>,
  CalmLensUploaderProps<File>
>(function CalmLensUploader({ unstyled, styleNonce, className, style, ...props }, ref) {
  const { root, domProps, uploader, inputs } = useUploader(props);
  const { upload, disabled, openPicker, openCamera } = uploader;
  const { controller } = upload;

  useImperativeHandle(
    ref,
    () => ({
      get element() {
        return root.current;
      },
      controller,
      openPicker,
      openCamera,
      start() {
        void controller.start();
      },
      clear() {
        controller.clear();
      },
      focus() {
        const button = root.current?.querySelector<HTMLElement>(
          '[data-cl-part="dropzone-actions"] button, button',
        );
        if (button) button.focus();
        else root.current?.focus();
      },
    }),
    [controller, disabled],
  );

  return (
    <WidgetErrorBoundary name="uploader">
      <div {...domProps} ref={root} className={className} data-cl-widget="uploader" style={style}>
        <WidgetStyles sheets={uploaderSheets} unstyled={unstyled} nonce={styleNonce} />
        {drawPart("div", dropzone(uploader))}
        {inputs()}
        {drawPart("ul", files(uploader))}
      </div>
    </WidgetErrorBoundary>
  );
});

/**
 * A drop zone and file list that uploads through an uploader, shows each file's progress
 * and moderation decision, and reports finished uploads to `onUploaded`.
 *
 * For a layout of your own, put its pieces inside `CalmLensUploader.Root`.
 */
export const CalmLensUploader = /* @__PURE__ */ Object.assign(StyledUploader, uploaderPieces);

export {
  type CalmLensUploaderRootProps,
  type UploaderItemProps,
  type UseCalmLensUploaderResult,
  useCalmLensUploader,
} from "./Pieces";
