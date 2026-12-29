"use client";

// React components for uploads and assets: `CalmLensUploader`, `CalmLensAsset` and the
// `useCalmLensUpload` hook for your own upload UI. They also work in Preact through
// `preact/compat`.

import type { UploadControllerOptions, UseCalmLensUploadResult } from "./ui/BrowserUpload";
import { useCalmLensUpload as useSharedCalmLensUpload } from "./ui/ReactUpload";
import type { UploadFile } from "./ui/UploadController";

export * from "./asset/React";
export * from "./chat/React";
export * from "./comments/React";
export * from "./composer/React";
export * from "./cropper/React";
export * from "./filmstrip/React";
export * from "./media/React";
export * from "./pages/React";
export * from "./photos/React";
export * from "./queue/React";
export * from "./report/React";
export * from "./reviews/React";
export type { MountedViewerKind } from "./ui/AssetViewerMount";
export {
  AssetViewerMount,
  getMountedViewerOptions,
  isMountedViewerKind,
} from "./ui/AssetViewerMount";
export type {
  CalmLensUpload,
  UploadControllerOptions,
  UploaderProps,
  UploadItem,
  UploadSnapshot,
  UseCalmLensUploadResult,
} from "./ui/BrowserUpload";
export { createUploadController } from "./ui/BrowserUpload";
export { widgetButtons } from "./ui/Button";
export * from "./ui/Core";
export * from "./ui/chat";
export * from "./ui/comments";
export * from "./ui/composer";
export * from "./ui/cropper";
export * from "./ui/filmstrip";
export type { HlsLoader, PdfLoaders } from "./ui/MediaLibraries";
export { enableHls, enablePdf } from "./ui/MediaLibraries";
export { MediaStreamPlayer } from "./ui/MediaStream";
export * from "./ui/pages";
export * from "./ui/photos";
export * from "./ui/picker";
export * from "./ui/queue";
export {
  type CalmLensContextValue,
  CalmLensProvider,
  type CalmLensProviderProps,
  useCalmLensContext,
} from "./ui/ReactUpload";
export * from "./ui/report";
export * from "./ui/reviews";
export * from "./ui/ServerPreview";
export * from "./ui/SiteTheme";
export * from "./ui/ThemeColors";
export type { TimelineOptions, TimelineRange, TimelineWidgetState } from "./ui/timeline";
export * from "./ui/viewers";
export * from "./ui/waveform";
export * from "./uploader/React";
export * from "./viewers/React";
export * from "./waveform/React";

/**
 * Uploads files through an uploader and re-renders as each one uploads and is checked. Use
 * it to build your own upload UI; `CalmLensUploader` is built on it. Uploads still running when
 * the component unmounts are cancelled.
 */
export const useCalmLensUpload = <F extends UploadFile = File>(
  options: UploadControllerOptions<F>,
): UseCalmLensUploadResult<F> => useSharedCalmLensUpload(options);
