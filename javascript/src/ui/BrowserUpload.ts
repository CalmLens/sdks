// The upload queue as the browser components use it: their files are browser `File`s, so these
// default to `File` where the shared core defaults to any `UploadFile`. `calmlens/react`,
// `/vue`, `/svelte` and `/elements` export these in place of the core's.

import type { CalmLensAppClientOptions } from "../client/CalmLensTypes";
import { canCrop, showCropStep } from "./BrowserCrop";
import { browserHumanCheck, canShowHumanCheck } from "./BrowserHumanCheck";
import { readUploadedImage } from "./BrowserPlaceholder";
import { resizeImageFile } from "./BrowserResize";
import { resolveMessages } from "./Messages";
import type { UploaderProps as CoreUploaderProps } from "./Props";
import type { UseCalmLensUploadResult as CoreUseCalmLensUploadResult } from "./ReactUpload";
import {
  type CalmLensUpload as CoreCalmLensUpload,
  type UploadControllerOptions as CoreUploadControllerOptions,
  type UploadItem as CoreUploadItem,
  type UploadSnapshot as CoreUploadSnapshot,
  createUploadController as createCoreUploadController,
  type UploadController,
  type UploadFile,
} from "./UploadController";
import { uploaderColorScheme } from "./UploaderTheme";

export type UploadItem<F extends UploadFile = File> = CoreUploadItem<F>;
export type CalmLensUpload<F extends UploadFile = File> = CoreCalmLensUpload<F>;
export type UploadSnapshot<F extends UploadFile = File> = CoreUploadSnapshot<F>;
export type UploadControllerOptions<F extends UploadFile = File> = CoreUploadControllerOptions<F>;
export type UploaderProps<F extends UploadFile = File> = CoreUploaderProps<F>;
export type UseCalmLensUploadResult<F extends UploadFile = File> = CoreUseCalmLensUploadResult<F>;

export const browserDefaultHumanCheck = <F extends UploadFile>(
  options: CoreUploadControllerOptions<F>,
  signal?: AbortSignal,
  onInteractive?: () => void,
): CalmLensAppClientOptions["humanCheck"] | undefined => {
  if (!canShowHumanCheck()) return undefined;
  const messages = resolveMessages(options.messages);
  return browserHumanCheck({
    cdnBaseUrl: options.cdnBaseUrl,
    title: messages.humanCheck,
    prompt: messages.humanCheckPrompt,
    theme: options.element && uploaderColorScheme(options.element),
    anchor: options.element,
    signal,
    onInteractive,
  });
};

/** Shows the crop step in the uploader's element. Without one, such as in your own UI, there is none. */
const browserCropStep = <F extends UploadFile>(
  file: F,
  options: CoreUploadControllerOptions<F>,
  signal: AbortSignal,
): Promise<F | undefined> | undefined => {
  const root = options.element?.();
  if (!root || !(file instanceof File) || !canCrop(file)) return undefined;
  return showCropStep(
    file,
    root,
    typeof options.crop === "object" ? options.crop : {},
    resolveMessages(options.messages),
    signal,
    options.icons,
  ) as Promise<File & F>;
};

/** Creates an upload queue for the browser components, such as one a form starts on submit. */
export const createUploadController = <F extends UploadFile = File>(
  options: UploadControllerOptions<F>,
): UploadController<F> =>
  createCoreUploadController(
    options,
    browserDefaultHumanCheck,
    browserCropStep,
    readUploadedImage,
    (file, resizeOptions, signal) =>
      file instanceof File
        ? (resizeImageFile(file, resizeOptions, signal) as Promise<File & F>)
        : Promise.resolve(file),
  );
