// Web entry for `@calmlens/react-native` when bundled with Expo Web / `react-native-web`.
// Accepts the exact same props and exports as `src/index.tsx` and adapts them onto
// `calmlens/react` and `calmlens/ui`.

export * from "./hooks";
export type {
  BackgroundUpload,
  BackgroundUploadOptions,
  BackgroundUploadRequest,
  BackgroundUploadStatus,
  BackgroundUploadSubscription,
  BackgroundUploads,
} from "./backgroundUploads";
export type {
  CalmLensAssetProps,
  CalmLensAudioProps,
  CalmLensChatProps,
  CalmLensCommentsProps,
  CalmLensComposerProps,
  CalmLensCropperProps,
  CalmLensDocumentProps,
  CalmLensDocumentViewerProps,
  CalmLensFileSource,
  CalmLensFilmstripProps,
  CalmLensIcon,
  CalmLensIconName,
  CalmLensIcons,
  CalmLensImageProps,
  CalmLensMediaPickerProps,
  CalmLensMessageOverrides,
  CalmLensPageStripProps,
  CalmLensPhotoEditorProps,
  CalmLensReportDialogProps,
  CalmLensReviewQueueProps,
  CalmLensReviewsProps,
  CalmLensSpreadsheetProps,
  CalmLensSpreadsheetViewerProps,
  CalmLensTextProps,
  CalmLensTextViewerProps,
  CalmLensTheme,
  CalmLensUploaderProps,
  CalmLensVideoProps,
  CalmLensWaveformProps,
  ChatAttachment,
  ChatComposerOptions,
  ChatItem,
  ChatItemStatus,
  ChatReaction,
  ChatReactionChoice,
  ChatRevealed,
  ComposerSubmission,
  EditorPhoto,
  EditorPhotoStatus,
  ImageCrop,
  MediaPlayback,
  MediaPlayerSource,
  PickedAsset,
  PickedFile,
  PickRequest,
  PostedComment,
  PostedReview,
  ReportReason,
  ReportSubmission,
  ReviewQueueDecision,
  ReviewQueueItem,
  ReviewQueuePage,
  ReviewQueueVerdict,
  TimelineRange,
  UploadedFile,
  UploadFailure,
} from "./index";

import { type BackgroundUploads, createBackgroundUploads, createUriUpload } from "./backgroundUploads";
import type { ComposerSubmission, UploadedFile } from "./index";
import type { CdnTransform } from "calmlens";

export { cropTransform } from "calmlens/react";
import {
  CalmLensAsset as WebAsset,
  CalmLensAudio as WebAudio,
  CalmLensChat as WebChat,
  CalmLensComments as WebComments,
  CalmLensComposer as WebComposer,
  CalmLensCropper as WebCropper,
  CalmLensFilmstrip as WebFilmstrip,
  CalmLensImage as WebImage,
  CalmLensMediaPicker as WebMediaPicker,
  CalmLensPageStrip as WebPageStrip,
  CalmLensPhotoEditor as WebPhotoEditor,
  CalmLensReportDialog as WebReportDialog,
  CalmLensReviewQueue as WebReviewQueue,
  CalmLensReviews as WebReviews,
  CalmLensUploader as WebUploader,
  CalmLensVideo as WebVideo,
  CalmLensWaveform as WebWaveform,
} from "calmlens/react";
import {
  type ComposerSubmission as WebSubmission,
  createDocumentViewer,
  createSpreadsheetViewer,
  createTextViewer,
  type SiteTheme,
  type ViewerAsset,
  type ViewerMessages,
  type WidgetIcons,
} from "calmlens/ui";
import { type CSSProperties, type ReactNode, useEffect, useRef } from "react";
import { type StyleProp, StyleSheet, type ViewStyle } from "react-native";
import type {
  CalmLensAssetProps,
  CalmLensAudioProps,
  CalmLensChatProps,
  CalmLensCommentsProps,
  CalmLensComposerProps,
  CalmLensCropperProps,
  CalmLensDocumentProps,
  CalmLensFilmstripProps,
  CalmLensIconName,
  CalmLensIcons,
  CalmLensImageProps,
  CalmLensMediaPickerProps,
  CalmLensPageStripProps,
  CalmLensPhotoEditorProps,
  CalmLensReportDialogProps,
  CalmLensReviewQueueProps,
  CalmLensReviewsProps,
  CalmLensSpreadsheetProps,
  CalmLensTextProps,
  CalmLensTheme,
  CalmLensUploaderProps,
  CalmLensVideoProps,
  CalmLensWaveformProps,
} from "./index";

/** Background uploads need the native iOS or Android module: `isSupported` is false on the web. */
export const backgroundUploads: BackgroundUploads = createBackgroundUploads(null);

/** Sends a file from its `uri` on iOS and Android. A browser's files have none: leave `upload` out there. */
export const uploadFromUri = createUriUpload(backgroundUploads);

function toSiteTheme(theme: CalmLensTheme | undefined): SiteTheme | undefined {
  if (!theme) return undefined;
  return {
    colorScheme: "auto",
    light: { primary: theme.accent ?? null, surface: theme.surface ?? null },
    dark: { primary: theme.accent ?? null, surface: theme.surface ?? null },
    radius: theme.radius ?? null,
    fontFamily: null,
  };
}

/** The web's names for the icons that have another there. It has none for sending and captions. */
const WEB_ICON_NAMES: Partial<Record<CalmLensIconName, keyof WidgetIcons | null>> = {
  audio: "file:audio",
  document: "file:documents",
  send: null,
  captions: null,
  captionsOff: null,
};

function toWebIcons(icons: CalmLensIcons | undefined): WidgetIcons | undefined {
  if (!icons) return undefined;
  const out: Record<string, WidgetIcons[keyof WidgetIcons]> = {};
  for (const [name, icon] of Object.entries(icons)) {
    const webName = WEB_ICON_NAMES[name as CalmLensIconName];
    if (icon?.web && webName !== null) out[webName ?? name] = icon.web;
  }
  return out;
}

function toWebStyle(
  style: StyleProp<ViewStyle> | undefined,
  theme: CalmLensTheme | undefined,
): CSSProperties | undefined {
  const flat = StyleSheet.flatten(style) as Record<string, unknown> | undefined;
  const out: Record<string, unknown> = flat ? { ...flat } : {};
  if (theme) {
    // `calmlens` before 0.80 reads the `accent` and `site` names, and this package allows it.
    if (theme.accent !== undefined) {
      out["--calmlens-primary"] = theme.accent;
      out["--calmlens-accent"] = theme.accent;
    }
    if (theme.accentText !== undefined) {
      out["--calmlens-primary-text"] = theme.accentText;
      out["--calmlens-accent-text"] = theme.accentText;
    }
    if (theme.text !== undefined) {
      out["--calmlens-theme-text"] = theme.text;
      out["--calmlens-site-text"] = theme.text;
    }
    if (theme.muted !== undefined) out["--calmlens-muted"] = theme.muted;
    if (theme.border !== undefined) out["--calmlens-border"] = theme.border;
    if (theme.surface !== undefined) out["--calmlens-surface"] = theme.surface;
    if (theme.background !== undefined) out["--calmlens-background"] = theme.background;
    if (theme.success !== undefined) out["--calmlens-success"] = theme.success;
    if (theme.warning !== undefined) out["--calmlens-warning"] = theme.warning;
    if (theme.danger !== undefined) out["--calmlens-danger"] = theme.danger;
    if (theme.radius !== undefined) out["--calmlens-radius"] = `${theme.radius}px`;
  }
  return Object.keys(out).length > 0 ? (out as CSSProperties) : undefined;
}

export function CalmLensComments({
  projectId,
  thread,
  namespace,
  url,
  title,
  token,
  getToken,
  tokenUrl,
  baseUrl,
  cdnBaseUrl,
  live,
  messages,
  theme,
  icons,
  onCommentPosted,
  style,
}: CalmLensCommentsProps): ReactNode {
  return (
    <WebComments
      projectId={projectId}
      thread={thread}
      namespace={namespace}
      url={url}
      title={title}
      token={token === null ? undefined : token}
      getToken={getToken}
      tokenUrl={tokenUrl}
      baseUrl={baseUrl}
      cdnBaseUrl={cdnBaseUrl}
      live={live}
      messages={messages}
      onCommentPosted={onCommentPosted}
      icons={toWebIcons(icons)}
      style={toWebStyle(style, theme)}
    />
  );
}

export function CalmLensReviews({
  projectId,
  thread,
  namespace,
  url,
  title,
  token,
  getToken,
  tokenUrl,
  sort,
  showTitle,
  allowReplies,
  baseUrl,
  cdnBaseUrl,
  live,
  messages,
  theme,
  icons,
  onReviewPosted,
  style,
}: CalmLensReviewsProps): ReactNode {
  return (
    <WebReviews
      projectId={projectId}
      thread={thread}
      namespace={namespace}
      url={url}
      title={title}
      token={token === null ? undefined : token}
      getToken={getToken}
      tokenUrl={tokenUrl}
      sort={sort}
      showTitle={showTitle}
      allowReplies={allowReplies}
      baseUrl={baseUrl}
      cdnBaseUrl={cdnBaseUrl}
      live={live}
      messages={messages}
      onReviewPosted={
        onReviewPosted
          ? (review) =>
              onReviewPosted({
                id: review.id,
                status: review.status,
                parentId: review.parentId,
                rating: review.rating ?? null,
                title: review.title ?? null,
                verified: review.verified ?? false,
              })
          : undefined
      }
      icons={toWebIcons(icons)}
      style={toWebStyle(style, theme)}
    />
  );
}

export function CalmLensUploader({
  projectId,
  uploaderId,
  token,
  getToken,
  tokenUrl,
  multiple,
  accept,
  baseUrl,
  cdnBaseUrl,
  messages,
  theme,
  icons,
  onUploaded,
  onRejected,
  onFailed,
  style,
}: CalmLensUploaderProps): ReactNode {
  return (
    <WebUploader
      projectId={projectId}
      uploaderId={uploaderId}
      token={token}
      getToken={getToken ? () => getToken() : undefined}
      tokenUrl={tokenUrl}
      multiple={multiple}
      accept={accept?.length ? accept.join(",") : undefined}
      baseUrl={baseUrl}
      cdnBaseUrl={cdnBaseUrl}
      messages={messages}
      theme={toSiteTheme(theme)}
      onUploaded={
        onUploaded
          ? (item) =>
              item.assetId &&
              onUploaded({
                assetId: item.assetId,
                decision: item.status ?? null,
                name: item.file.name,
                contentType: item.file.type || "application/octet-stream",
              })
          : undefined
      }
      onRejected={
        onRejected
          ? (item) =>
              item.assetId &&
              onRejected({
                assetId: item.assetId,
                decision: item.status ?? null,
                unmetFaceRequirement:
                  (item.unmetRequirement?.replace(
                    "face-detection/",
                    "",
                  ) as UploadedFile["unmetFaceRequirement"]) ?? null,
                name: item.file.name,
                contentType: item.file.type || "application/octet-stream",
              })
          : undefined
      }
      onFailed={
        onFailed
          ? (item) =>
              onFailed({
                errorCode: item.errorCode ?? null,
                assetId: item.assetId ?? null,
                name: item.file.name,
                contentType: item.file.type || "application/octet-stream",
              })
          : undefined
      }
      icons={toWebIcons(icons)}
      style={toWebStyle(style, theme)}
    />
  );
}

export function CalmLensMediaPicker({
  projectId,
  token,
  getToken,
  tokenUrl,
  multiple,
  maxSelected,
  accept,
  folderId,
  baseUrl,
  messages,
  theme,
  icons,
  onSelect,
  onCancel,
  onSelectionChange,
  style,
}: CalmLensMediaPickerProps): ReactNode {
  return (
    <WebMediaPicker
      projectId={projectId}
      token={token}
      getToken={getToken}
      tokenUrl={tokenUrl}
      multiple={multiple}
      maxSelected={maxSelected}
      accept={accept}
      folderId={folderId}
      baseUrl={baseUrl}
      messages={messages}
      theme={toSiteTheme(theme)}
      onSelect={(assets) => onSelect(assets as Parameters<typeof onSelect>[0])}
      onCancel={onCancel}
      onSelectionChange={
        onSelectionChange
          ? (assets) => onSelectionChange(assets as Parameters<typeof onSelectionChange>[0])
          : undefined
      }
      icons={toWebIcons(icons)}
      style={toWebStyle(style, theme)}
    />
  );
}

export function CalmLensAsset({
  src,
  alt,
  display,
  viewerClaims,
  lens,
  transform,
  widths,
  stream,
  messages,
  theme,
  icons,
  onExpired,
  style,
}: CalmLensAssetProps): ReactNode {
  const image =
    lens !== undefined || transform !== undefined || widths !== undefined
      ? {
          lens,
          transform: transform as CdnTransform | undefined,
          widths,
        }
      : undefined;
  const video = stream !== undefined ? { stream } : undefined;
  return (
    <WebAsset
      src={src}
      alt={alt}
      display={display}
      viewerClaims={viewerClaims}
      image={image}
      video={video}
      messages={messages}
      onExpired={onExpired}
      icons={toWebIcons(icons)}
      style={toWebStyle(style, theme)}
    />
  );
}

export function CalmLensImage({
  src,
  alt,
  widths,
  lens,
  transform,
  viewerClaims,
  contentMode,
  theme,
  onLoad,
  onError,
  style,
}: CalmLensImageProps): ReactNode {
  const webStyle: CSSProperties = {
    ...toWebStyle(style, theme),
    ...(contentMode ? { objectFit: contentMode === "fill" ? "cover" : "contain" } : {}),
  };
  return (
    <WebImage
      src={src}
      alt={alt ?? ""}
      widths={widths}
      lens={lens}
      transform={transform as CdnTransform | undefined}
      viewerClaims={viewerClaims}
      onLoad={onLoad ? () => onLoad() : undefined}
      onError={onError ? () => onError() : undefined}
      style={webStyle}
    />
  );
}

export function CalmLensVideo({
  src,
  stream,
  captions,
  alt,
  viewerClaims,
  messages,
  theme,
  style,
}: CalmLensVideoProps): ReactNode {
  return (
    <WebVideo
      src={src}
      stream={stream}
      captions={captions}
      aria-label={alt}
      viewerClaims={viewerClaims}
      messages={messages}
      style={toWebStyle(style, theme)}
    />
  );
}

export function CalmLensAudio({
  src,
  stream,
  captions,
  waveform,
  alt,
  viewerClaims,
  messages,
  theme,
  icons,
  style,
}: CalmLensAudioProps): ReactNode {
  return (
    <WebAudio
      src={src}
      stream={stream}
      captions={captions}
      waveform={waveform}
      aria-label={alt}
      viewerClaims={viewerClaims}
      messages={messages}
      icons={toWebIcons(icons)}
      style={toWebStyle(style, theme)}
    />
  );
}

export function CalmLensWaveform({
  peaks,
  theme,
  icons,
  style,
  ...props
}: CalmLensWaveformProps): ReactNode {
  return (
    <WebWaveform
      {...props}
      peaks={peaks}
      theme={toSiteTheme(theme)}
      icons={toWebIcons(icons)}
      style={toWebStyle(style, theme)}
    />
  );
}

export function CalmLensFilmstrip({
  theme,
  icons,
  style,
  ...props
}: CalmLensFilmstripProps): ReactNode {
  return (
    <WebFilmstrip
      {...props}
      theme={toSiteTheme(theme)}
      icons={toWebIcons(icons)}
      style={toWebStyle(style, theme)}
    />
  );
}

export function CalmLensCropper({
  theme,
  icons,
  style,
  ...props
}: CalmLensCropperProps): ReactNode {
  return (
    <WebCropper
      {...props}
      theme={toSiteTheme(theme)}
      icons={toWebIcons(icons)}
      style={toWebStyle(style, theme)}
    />
  );
}

export function CalmLensPageStrip({
  theme,
  icons,
  style,
  ...props
}: CalmLensPageStripProps): ReactNode {
  return (
    <WebPageStrip
      {...props}
      theme={toSiteTheme(theme)}
      icons={toWebIcons(icons)}
      style={toWebStyle(style, theme)}
    />
  );
}

/** What a composer sent, as the native views report it. */
const toSubmission = (submission: WebSubmission): ComposerSubmission => ({
  text: submission.text,
  assetIds: submission.attachments
    .map((item) => item.assetId)
    .filter((id): id is string => typeof id === "string" && id.length > 0),
  files: submission.files.map((file) => ({
    name: file.name,
    contentType: file.type || "application/octet-stream",
  })),
});

export function CalmLensComposer({
  defaultValue,
  placeholder,
  maxLength,
  allowEmpty,
  clearOnSubmit,
  accept,
  multiple,
  maxFiles,
  attachments,
  projectId,
  uploaderId,
  token,
  getToken,
  tokenUrl,
  baseUrl,
  cdnBaseUrl,
  messages,
  theme,
  icons,
  onSubmit,
  onCancel,
  style,
}: CalmLensComposerProps): ReactNode {
  return (
    <WebComposer
      defaultValue={defaultValue}
      placeholder={placeholder}
      maxLength={maxLength}
      allowEmpty={allowEmpty}
      clearOnSubmit={clearOnSubmit}
      accept={accept?.length ? accept.join(",") : undefined}
      multiple={multiple}
      maxFiles={maxFiles}
      attachments={attachments}
      projectId={projectId}
      uploaderId={uploaderId}
      token={token}
      getToken={getToken ? () => getToken() : undefined}
      tokenUrl={tokenUrl}
      baseUrl={baseUrl}
      cdnBaseUrl={cdnBaseUrl}
      messages={messages}
      theme={toSiteTheme(theme)}
      onSubmit={(submission) => onSubmit(toSubmission(submission))}
      onCancel={onCancel}
      icons={toWebIcons(icons)}
      style={toWebStyle(style, theme)}
    />
  );
}

const SYNTHETIC_VIEWER_ASSET = (type: ViewerAsset["type"], src = ""): ViewerAsset => ({
  id: "viewer",
  projectId: "",
  type,
  name: "",
  availability: "available",
  altText: null,
  content:
    type === "multimedia-document"
      ? { rendered: { kind: "pdf" } }
      : { ...(src ? {} : {}) },
});

export function CalmLensText({ text, theme, style }: CalmLensTextProps): ReactNode {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const viewer = createTextViewer(ref.current, {
      src: "",
      asset: SYNTHETIC_VIEWER_ASSET("plaintext-document"),
      text,
    });
    return () => viewer.destroy();
  }, [text]);
  return <div ref={ref} style={toWebStyle(style, theme)} />;
}

export function CalmLensSpreadsheet({
  text,
  pageSize = 100,
  messages,
  theme,
  icons,
  style,
}: CalmLensSpreadsheetProps): ReactNode {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const viewer = createSpreadsheetViewer(ref.current, {
      src: "",
      asset: SYNTHETIC_VIEWER_ASSET("multimedia-document"),
      text,
      pageSize,
      messages: messages as Partial<ViewerMessages> | undefined,
      icons: toWebIcons(icons),
    });
    return () => viewer.destroy();
  }, [text, pageSize, messages, icons]);
  return <div ref={ref} style={toWebStyle(style, theme)} />;
}

export function CalmLensDocument({
  src,
  initialPage,
  messages,
  theme,
  icons,
  style,
}: CalmLensDocumentProps): ReactNode {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const viewer = createDocumentViewer(ref.current, {
      src,
      asset: SYNTHETIC_VIEWER_ASSET("multimedia-document", src),
      initialPage,
      messages: messages as Partial<ViewerMessages> | undefined,
      icons: toWebIcons(icons),
    });
    return () => viewer.destroy();
  }, [src, initialPage, messages, icons]);
  return <div ref={ref} style={toWebStyle(style, theme)} />;
}

/** @deprecated Renamed to `CalmLensText`. */
export const CalmLensTextViewer = CalmLensText;
/** @deprecated Renamed to `CalmLensSpreadsheet`. */
export const CalmLensSpreadsheetViewer = CalmLensSpreadsheet;
/** @deprecated Renamed to `CalmLensDocument`. */
export const CalmLensDocumentViewer = CalmLensDocument;

export function CalmLensChat({
  composer: { accept, ...composer } = {},
  theme,
  icons,
  onSend,
  style,
  ...props
}: CalmLensChatProps): ReactNode {
  return (
    <WebChat
      {...props}
      composer={{ ...composer, accept: accept?.length ? accept.join(",") : undefined }}
      theme={toSiteTheme(theme)}
      onSend={onSend ? (submission) => onSend(toSubmission(submission)) : undefined}
      icons={toWebIcons(icons)}
      style={toWebStyle(style, theme)}
    />
  );
}

export function CalmLensReportDialog<S = unknown>({
  theme,
  icons,
  onReport,
  ...props
}: CalmLensReportDialogProps<S>): ReactNode {
  return (
    <WebReportDialog
      {...props}
      theme={toSiteTheme(theme)}
      onReport={(report) => onReport({ ...report, subject: props.subject })}
      icons={toWebIcons(icons)}
      style={toWebStyle(undefined, theme)}
    />
  );
}

export function CalmLensPhotoEditor({
  accept,
  theme,
  icons,
  onAdd,
  style,
  // The browser has its own picker.
  pick: _pick,
  // A closed page can't upload.
  background: _background,
  ...props
}: CalmLensPhotoEditorProps): ReactNode {
  return (
    <WebPhotoEditor
      {...props}
      accept={accept?.length ? accept.join(",") : undefined}
      theme={toSiteTheme(theme)}
      onAdd={
        onAdd
          ? ({ assetId, status, file }) =>
              onAdd({
                assetId,
                decision: status ?? null,
                name: file.name,
                contentType: file.type || "application/octet-stream",
              })
          : undefined
      }
      icons={toWebIcons(icons)}
      style={toWebStyle(style, theme)}
    />
  );
}

export function CalmLensReviewQueue({ theme, icons, style, ...props }: CalmLensReviewQueueProps): ReactNode {
  return <WebReviewQueue {...props} theme={toSiteTheme(theme)} icons={toWebIcons(icons)} style={toWebStyle(style, theme)} />;
}
