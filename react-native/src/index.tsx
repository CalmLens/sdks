// CalmLens views for React Native: the native iOS (SwiftUI) and Android (Jetpack Compose) comments,
// uploader, media picker and asset views, with the same behaviour, text and accessibility as the native SDKs, your
// app's picker, player and theme.
// They are Expo native views, so an app needs a development build (not Expo Go).

export * from "./hooks";
import type {
  ChatItem,
  ChatReactionChoice,
  ChatRevealed,
  EditorPhoto,
  ImageCrop,
  ReportReason,
  ReportSubmission,
  ReviewQueueDecision,
  ReviewQueueItem,
  ReviewQueuePage,
  ReviewQueueVerdict,
  WidgetIcons,
} from "calmlens/ui";
import type { ImageTransformOptions } from "calmlens";
import { requireNativeModule, requireNativeView, requireOptionalNativeModule } from "expo";
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";
import { nextMeasuredHeight, resolveAutoSizeStyle } from "./autoSize";
import {
  type BackgroundUploads,
  createBackgroundUploads,
  createUriUpload,
  type NativeBackgroundUploads,
} from "./backgroundUploads";
import {
  type AppCallbacks,
  type CallbackRequest,
  given,
  milliseconds,
  runCallback,
} from "./callbacks";
import {
  type CommentsTokenState,
  createCommentsTokenController,
  hasAsyncCommentsTokenSource,
} from "./commentsToken";
import {
  type NativeSyntheticEvent,
  Platform,
  type StyleProp,
  StyleSheet,
  View,
  type ViewStyle,
} from "react-native";

export type {
  ChatAttachment,
  ChatItem,
  ChatItemStatus,
  ChatReaction,
  ChatReactionChoice,
  ChatRevealed,
  EditorPhoto,
  EditorPhotoStatus,
  ImageCrop,
  ReportReason,
  ReportSubmission,
  ReviewQueueDecision,
  ReviewQueueItem,
  ReviewQueuePage,
  ReviewQueueVerdict,
} from "calmlens/ui";

/** Text to replace in a view, by message key or error code, such as `{ post: "Send" }`. */
export type CalmLensMessageOverrides = Record<string, string>;

/**
 * The views' colours and corner radius, the same settings as the JavaScript components' theme.
 * Colours are `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()` or `rgba()`; anything left out keeps the
 * platform's own colour, so the views follow light and dark mode.
 */
export interface CalmLensTheme {
  /** Buttons, links and the progress bar. */
  accent?: string;
  /** Text on the accent colour. */
  accentText?: string;
  /** Body text. */
  text?: string;
  /** Secondary text, such as notes and a file's size. */
  muted?: string;
  /** Borders and the progress track. */
  border?: string;
  /** The pick area's and notices' fill. */
  surface?: string;
  /** Behind the comments and the file rows; none by default. */
  background?: string;
  success?: string;
  warning?: string;
  danger?: string;
  /** The pick area's, file rows' and media's corner radius. */
  radius?: number;
}

const themeProp = (theme: CalmLensTheme | undefined) =>
  theme === undefined ? undefined : JSON.stringify(theme);

/** An icon of your own on each platform. One you leave out keeps the built-in icon there. */
export interface CalmLensIcon {
  /** An SF Symbol, or an image in your app's asset catalogue. */
  ios?: string;
  /** A vector or bitmap drawable in your app's resources, without its extension. */
  android?: string;
  /** SVG path data, as the JavaScript components take it. */
  web?: NonNullable<WidgetIcons["play"]>;
}

/** What the views' icons are for, mostly by the same names as in the JavaScript components. */
export type CalmLensIconName =
  | "play"
  | "pause"
  | "star"
  | "starFilled"
  | "react"
  | "report"
  | "more"
  | "attach"
  | "send"
  | "add"
  | "remove"
  | "check"
  | "success"
  | "warning"
  | "error"
  | "camera"
  | "folder"
  | "image"
  | "video"
  | "audio"
  | "document"
  | "file"
  | "previousPage"
  | "nextPage"
  | "captions"
  | "captionsOff"
  | "rotate"
  | "mirror"
  | "zoomIn"
  | "zoomOut"
  | "grip";

/** Your own icons, shown in the colour of the text around them. */
export type CalmLensIcons = Partial<Record<CalmLensIconName, CalmLensIcon>>;

/** This platform's names for the icons. */
const iconsProp = (icons: CalmLensIcons | undefined) =>
  icons === undefined
    ? undefined
    : JSON.stringify(
        Object.fromEntries(
          Object.entries(icons).map(([name, icon]) => [
            name,
            Platform.OS === "ios" ? icon?.ios : icon?.android,
          ]),
        ),
      );

/** A comment the reader posted. */
export interface PostedComment {
  id: string;
  /** `published`, `limited`, `pending` or `removed`. */
  status: string;
  parentId: string | null;
}

/** A review (or reply) the reader posted. */
export interface PostedReview {
  id: string;
  /** `published`, `limited`, `pending` or `removed`. */
  status: string;
  parentId: string | null;
  rating: number | null;
  title: string | null;
  verified: boolean;
}

export interface CalmLensReviewsProps {
  /** The project ID. Enable Native apps in your project settings. */
  projectId: string;
  /** The thread's key, such as a product ID or slug. */
  thread: string;
  /** Namespaces separate review threads that share a key. Defaults to `reviews`. */
  namespace?: string;
  /** Optional page URL stored when creating the thread. */
  url?: string;
  /** Optional page title stored when creating the thread. */
  title?: string;
  /**
   * The reader's client token (`clct_…`) with `author` capability from your server (optionally with
   * `author.verified`), or null for a signed-out reader.
   */
  token?: string | null;
  /** Returns a client token for your signed-in reader, or null when signed out. */
  getToken?: () => Promise<string | null>;
  /**
   * An endpoint on your server that answers a `POST` of `{ projectId }` with `{ token }`, when
   * `token` and `getToken` aren't given.
   */
  tokenUrl?: string;
  /** Initial sort order. Defaults to `newest`. */
  sort?: "newest" | "top" | "highest" | "lowest";
  /** Show the optional review headline field. Defaults to `true`. */
  showTitle?: boolean;
  /** Show replies under reviews. Defaults to `true`. */
  allowReplies?: boolean;
  /** The API, `https://api.calmlens.com/v1` by default. */
  baseUrl?: string;
  /** The CDN, which serves the human check; `https://cdn.calmlens.com/v1` by default. */
  cdnBaseUrl?: string;
  /** Whether to show live updates over WebSocket; true by default. */
  live?: boolean;
  messages?: CalmLensMessageOverrides;
  theme?: CalmLensTheme;
  icons?: CalmLensIcons;
  onReviewPosted?: (review: PostedReview) => void;
  style?: StyleProp<ViewStyle>;
}

export interface CalmLensCommentsProps {
  /** The project ID. Enable Native apps in your project settings. */
  projectId: string;
  /** The thread's key, such as the article's ID. */
  thread: string;
  /** Namespaces separate discussions that share a thread key. Defaults to `default`. */
  namespace?: string;
  /** Optional page URL stored when creating the thread. */
  url?: string;
  /** Optional page title stored when creating the thread. */
  title?: string;
  /**
   * The reader's client token (`clct_…`) with `author` capability from your server, or null for a
   * signed-out reader, who can read but not post.
   */
  token?: string | null;
  /** Returns a client token for your signed-in reader, or null when signed out. */
  getToken?: () => Promise<string | null>;
  /**
   * An endpoint on your server that answers a `POST` of `{ projectId }` with `{ token }`, when
   * `token` and `getToken` aren't given.
   */
  tokenUrl?: string;
  /** The API, `https://api.calmlens.com/v1` by default. */
  baseUrl?: string;
  /** The CDN, which serves the human check; `https://cdn.calmlens.com/v1` by default. */
  cdnBaseUrl?: string;
  /** Whether to show others' comments, edits and removals as they happen; true by default. */
  live?: boolean;
  messages?: CalmLensMessageOverrides;
  theme?: CalmLensTheme;
  icons?: CalmLensIcons;
  onCommentPosted?: (comment: PostedComment) => void;
  style?: StyleProp<ViewStyle>;
}

/** Where the person adds files from: the camera, the photo library, or files and cloud drives. */
export type CalmLensFileSource = "camera" | "photos" | "files";

/** What the uploader or media picker asks your picker for. */
export interface PickRequest {
  /** Where the person chose to add files from; the uploader always asks for `files`. */
  source: CalmLensFileSource;
  /** Whether the view takes more than one file. */
  multiple: boolean;
  /** The view's `accept` list, such as `image/*`, to limit the picker to those types. */
  accept: string;
}

/** A file your picker returned: where it is, and its name and MIME type when the picker knows them. */
export interface PickedFile {
  /** A `file://` URI, or on Android a `content://` URI. */
  uri: string;
  name?: string;
  type?: string;
}

/** An upload the uploader finished. */
export interface UploadedFile {
  assetId: string;
  /** The moderation decision, when the uploader reveals decisions. */
  decision: string | null;
  name: string;
  contentType: string;
  /** Why a photo doesn't meet the uploader's face rule, or null. Set only for `onRejected`. */
  unmetFaceRequirement?: "too-few" | "too-many" | "not-evaluated" | null;
}

/** A file the uploader couldn't upload or have checked. */
export interface UploadFailure {
  errorCode: string | null;
  assetId: string | null;
  name: string;
  contentType: string;
}

export interface CalmLensUploaderProps {
  /** The project ID (`proj_…`), used to load the project theme and human check. */
  projectId?: string;
  uploaderId: string;
  /** A client token (`clct_…`) your server signed (`clientTokens.sign`), when the uploader needs one. */
  token?: string;
  /** Fetches a new client token from your server for each upload, instead of `token`. */
  getToken?: () => Promise<string>;
  /** An endpoint on your server that answers a `POST` with `{ token }`. */
  tokenUrl?: string;
  /** Whether the reader can pick several files. */
  multiple?: boolean;
  /** The MIME types to offer, such as `image/*`; any file by default. */
  accept?: string[];
  baseUrl?: string;
  cdnBaseUrl?: string;
  messages?: CalmLensMessageOverrides;
  theme?: CalmLensTheme;
  icons?: CalmLensIcons;
  /**
   * Opens your app's picker, such as `expo-image-picker` or `expo-document-picker`, in place of the
   * system's document picker, and resolves with the picked files; none when the person cancels.
   */
  pick?: (request: PickRequest) => Promise<readonly PickedFile[] | null | undefined>;
  /** Called with each upload that wasn't rejected. */
  onUploaded?: (file: UploadedFile) => void;
  /** Called with each upload that was blocked or purged. */
  onRejected?: (file: UploadedFile) => void;
  /** Called with each file that failed to upload or check. */
  onFailed?: (failure: UploadFailure) => void;
  style?: StyleProp<ViewStyle>;
}

/** One of a project's assets, as the media picker lists it and returns it once chosen. */
export interface PickedAsset {
  id: string;
  name: string;
  mimeType: string;
  kind: "image" | "video" | "audio" | "document" | "file";
  /** Its size in bytes. */
  size: number;
  width: number | null;
  height: number | null;
  /** The folder ID it is in, or `null` for the project root. */
  folderId: string | null;
  /** When it was uploaded, in milliseconds since the Unix epoch. */
  createdAt: number;
  /** Its CDN URL, to show with `CalmLensAsset` or keep. */
  url: string;
  /** A small preview image's URL, when it has one. */
  previewUrl: string | null;
  altText: string | null;
}

export interface CalmLensMediaPickerProps {
  /** The project whose assets are listed. */
  projectId: string;
  /** A client token (`clct_…`) with `read` (and optional `upload`) capability from your server (`clientTokens.sign`). */
  token?: string;
  /** Fetches a fresh client token from your server, when there's no `token` and once it expires. */
  getToken?: () => Promise<string>;
  /** An endpoint on your server that answers a `POST` of `{ projectId }` with `{ token }`. */
  tokenUrl?: string;
  /** Whether the reader can choose several assets. */
  multiple?: boolean;
  /** The most assets that can be chosen with `multiple`. */
  maxSelected?: number;
  /** The file types to list, as in an HTML `accept` attribute: `image/*,video/mp4`. */
  accept?: string;
  /** The folder ID shown first (`fldr_…`), defaulting to the token's root folder or project root. */
  folderId?: string;
  /**
   * An uploader of the project, to let the person add new files: from the camera, the photo library,
   * or files and cloud drives. Each uploads through it, and the picker chooses it once moderation
   * allows it for everyone.
   */
  uploaderId?: string;
  /** Where the person can add files from, with `uploaderId`; all three by default. The camera shows only on devices that have one. */
  sources?: readonly CalmLensFileSource[];
  /**
   * Opens your app's picker for a source in place of the system's, and resolves with the picked
   * files; none when the person cancels.
   */
  pick?: (request: PickRequest) => Promise<readonly PickedFile[] | null | undefined>;
  baseUrl?: string;
  /** The CDN, which serves the human check; `https://cdn.calmlens.com/v1` by default. */
  cdnBaseUrl?: string;
  messages?: CalmLensMessageOverrides;
  theme?: CalmLensTheme;
  icons?: CalmLensIcons;
  /** Called with the chosen assets when the reader presses the select button. */
  onSelect: (assets: PickedAsset[]) => void;
  /** Called when the reader presses the cancel button, which shows only with it. */
  onCancel?: () => void;
  /** Called whenever the chosen assets change. */
  onSelectionChange?: (assets: PickedAsset[]) => void;
  /** Give it a height, such as `flex: 1`: its file grid scrolls within it. */
  style?: StyleProp<ViewStyle>;
}

/** Where a player was when it failed. */
export interface MediaPlayback {
  /** Seconds from the start. */
  position: number;
  playing: boolean;
}

/** A video or audio file or stream for your app's player to play. */
export interface MediaPlayerSource {
  kind: "video" | "audio";
  /**
   * What to play: the adaptive stream (an HLS playlist, which AVPlayer and ExoPlayer play) when it
   * is ready, or the rendered file. If the stream fails, the view hands your player the file.
   */
  src: string;
  /** Whether `src` is the HLS stream, for players that are told the source's type. */
  streaming: boolean;
  /** The preview still, if the asset has one: a video's poster or an audio waveform. */
  poster?: string;
  /** Audio's waveform peaks from 0 to 1. */
  peaks?: readonly number[];
  /** WebVTT captions when available. */
  captions?: { src: string; language?: string | null };
  /** Describes the media. */
  alt: string;
  /** Where to resume once `src` has loaded, after a failure. */
  resumeFrom?: MediaPlayback;
  /**
   * Call when the player fails, with where it was: a stream gives way to the file; a file plays
   * again once beneath a fresh asset URL from `onExpired`, and otherwise the CDN decides between
   * the unavailable and age notices.
   */
  onError: (playback?: MediaPlayback) => void;
  /** Call once the player has loaded `src`, so a later expiry can fetch a fresh URL again. */
  onLoad: () => void;
}

export interface CalmLensAssetProps {
  /** The asset URL: `getAssetUrl`, or a URL your server signed. */
  src: string;
  /** Describes the content; the asset's own alt text by default, `""` for decorative. */
  alt?: string;
  /** `full` (the default) or `preview` (its still). */
  display?: "full" | "preview";
  /** The viewer's claims: their country and whether they confirmed their age. */
  viewerClaims?: { region?: string; ageConfirmed?: boolean };
  /** A lens for images. */
  lens?: string;
  /** An image transform: a selector such as `fit=cover`, or structured options. */
  transform?: string | Record<string, unknown>;
  /** The widths to offer images at. */
  widths?: number[];
  /** Whether video and audio play their adaptive stream once it is ready; true by default. */
  stream?: boolean;
  messages?: CalmLensMessageOverrides;
  theme?: CalmLensTheme;
  icons?: CalmLensIcons;
  /**
   * Returns a fresh asset URL once a signed one expires; your server signs it. Without it, an
   * expired URL shows the unavailable notice.
   */
  onExpired?: () => Promise<string>;
  /**
   * Plays video and audio in your app's player, such as `expo-video`, over the view. Without it,
   * video and audio show their preview still with a button that opens them.
   */
  renderPlayer?: (source: MediaPlayerSource) => ReactNode;
  /** Opens video, audio, documents and websites; the system opens them by default. */
  onOpen?: (url: string) => void;
  /** The view's size: give it a width and an aspect ratio or height. */
  style?: StyleProp<ViewStyle>;
}

type Event<T> = NativeSyntheticEvent<T>;

const CalmLens = requireNativeModule<{
  resolveText(requestId: string, text: string | null, message: string | null): Promise<void>;
  resolvePick(requestId: string, files: PickedFile[] | null): Promise<void>;
  resolveCall(
    requestId: string,
    value: string | null,
    failed: boolean,
    message: string | null,
  ): Promise<void>;
  mediaFailed(playerId: string, position: number, playing: boolean): Promise<void>;
  mediaLoaded(playerId: string): Promise<void>;
}>("CalmLens");

/** Answers a view's request for text, such as an upload or comments token, with what `get` resolves to. */
const answerText = (
  requestId: string,
  get: (() => Promise<string | null | undefined>) | undefined,
) => {
  if (!get) {
    void CalmLens.resolveText(requestId, null, "No callback provided");
    return;
  }
  get().then(
    (text) => CalmLens.resolveText(requestId, text ?? null, null),
    (error: unknown) =>
      CalmLens.resolveText(
        requestId,
        null,
        error instanceof Error ? error.message : String(error),
      ),
  );
};

export type {
  BackgroundUpload,
  BackgroundUploadOptions,
  BackgroundUploadRequest,
  BackgroundUploadStatus,
  BackgroundUploadSubscription,
  BackgroundUploads,
} from "./backgroundUploads";

/**
 * Uploads that carry on when the person leaves the app, and whose results are here the next time it
 * runs: `URLSession` background transfers on iOS, and user-initiated transfers or WorkManager on
 * Android. Files are read from disk, never into JavaScript.
 */
export const backgroundUploads: BackgroundUploads = createBackgroundUploads(
  // Missing from a build made before the module existed, which may still get this JavaScript.
  requireOptionalNativeModule<NativeBackgroundUploads>("CalmLensBackgroundUploads"),
);

/**
 * An `upload` option for `useCalmLensUpload` that sends each file natively from its `uri`, instead of
 * reading it into memory.
 */
export const uploadFromUri = createUriUpload(backgroundUploads);

type NativeCall = Event<CallbackRequest>;

const answerCall = ({ nativeEvent }: NativeCall, callbacks: AppCallbacks) => {
  void runCallback(nativeEvent, callbacks, CalmLens.resolveCall);
};

type NativeProps = Record<string, unknown> & { style?: StyleProp<ViewStyle> };
const NativeHost =
  Platform.OS === "android"
    ? requireNativeView<{
        style?: StyleProp<ViewStyle>;
        collapsable: boolean;
        children: ReactNode;
      }>("CalmLens", "CalmLensHostView")
    : null;
/**
 * A native view. On Android each renders its Compose view inside a host that owns the
 * composition, sized by the component's style.
 */
const nativeView = (name: string) => {
  const Native = requireNativeView<NativeProps>("CalmLens", name);
  if (!NativeHost) return Native;
  return ({ style, ...props }: NativeProps): ReactNode => (
    <NativeHost style={style} collapsable={false}>
      <Native {...props} />
    </NativeHost>
  );
};
const NativeComments = nativeView("CalmLensCommentsView");
const NativeReviews = nativeView("CalmLensReviewsView");
const NativeUploader = nativeView("CalmLensUploaderView");
const NativeViewer = nativeView("CalmLensViewerView");
const NativeAsset = nativeView("CalmLensAssetView");
const NativeMediaPicker = nativeView("CalmLensMediaPickerView");
const NativeImage = nativeView("CalmLensImageView");
const NativeVideo = nativeView("CalmLensVideoView");
const NativeAudio = nativeView("CalmLensAudioView");
const NativeWaveform = nativeView("CalmLensWaveformView");
const NativeFilmstrip = nativeView("CalmLensFilmstripView");
const NativeCropper = nativeView("CalmLensCropperView");
const NativePageStrip = nativeView("CalmLensPageStripView");
const NativeComposer = nativeView("CalmLensComposerView");
const NativeChat = nativeView("CalmLensChatView");
const NativeReportDialog = nativeView("CalmLensReportDialogView");
const NativePhotoEditor = nativeView("CalmLensPhotoEditorView");
const NativeReviewQueue = nativeView("CalmLensReviewQueueView");

async function fetchTokenFromUrl(
  tokenUrl: string,
  body: Record<string, unknown>,
): Promise<string | null> {
  const response = await fetch(tokenUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as { token?: unknown };
  if (!response.ok) {
    throw new Error(`Your token endpoint answered ${response.status} without a token`);
  }
  return typeof data.token === "string" && data.token ? data.token : null;
}

function resolveTokenSource(
  getToken: (() => Promise<string>) | undefined,
  tokenUrl: string | undefined,
  body: Record<string, unknown>,
): (() => Promise<string>) | undefined {
  if (getToken) return getToken;
  if (!tokenUrl) return undefined;
  return async () => {
    const value = await fetchTokenFromUrl(tokenUrl, body);
    if (!value) throw new Error("Your token endpoint answered without a token");
    return value;
  };
}

/**
 * Lets the reader choose one or several of a project's assets: its folders, a search across every
 * folder, and a grid of files to choose from. It returns each chosen asset's ID and CDN URL. It
 * lists with a client token (`clct_…`) with `read` capability from your server, never an API key.
 * Give it a height: its file grid scrolls within it.
 */
export function CalmLensMediaPicker({
  getToken,
  tokenUrl,
  pick,
  onSelect,
  onCancel,
  onSelectionChange,
  theme,
  icons,
  style,
  ...props
}: CalmLensMediaPickerProps): ReactNode {
  const tokenSource = resolveTokenSource(getToken, tokenUrl, { projectId: props.projectId });
  return (
    <NativeMediaPicker
      {...props}
      theme={themeProp(theme)}
      icons={iconsProp(icons)}
      requestsTokens={tokenSource !== undefined}
      onTokenRequest={(event: Event<{ requestId: string }>) =>
        answerText(event.nativeEvent.requestId, tokenSource)
      }
      picksFiles={pick !== undefined}
      onPickRequest={(event: Event<{ requestId: string } & PickRequest>) =>
        answerPick(event.nativeEvent, pick)
      }
      cancellable={onCancel !== undefined}
      onChoose={(event: Event<{ assets: PickedAsset[] }>) => onSelect(event.nativeEvent.assets)}
      onCancel={() => onCancel?.()}
      onSelectionChange={(event: Event<{ assets: PickedAsset[] }>) =>
        onSelectionChange?.(event.nativeEvent.assets)
      }
      style={style}
    />
  );
}

const useAutoSizeStyle = (style: StyleProp<ViewStyle>) => {
  const [measuredHeight, setMeasuredHeight] = useState<number>();
  const { resolvedStyle, autoSize } = resolveAutoSizeStyle(
    style,
    measuredHeight,
    StyleSheet.flatten,
  );
  return {
    resolvedStyle,
    autoSize,
    onAutoSize: (event: Event<{ height: number }>) => {
      // Read now: React lets go of the event before it runs the update.
      const height = event.nativeEvent?.height;
      setMeasuredHeight((prev) => nextMeasuredHeight(prev, height));
    },
  };
};

/**
 * A comment thread: its comments and replies, likes, edits, reports, a composer for signed-in
 * readers, and the project's human check when it asks for one. It grows to fit its comments, so put
 * it in a `ScrollView`.
 */
export function CalmLensComments({
  token,
  getToken,
  tokenUrl,
  onCommentPosted,
  theme,
  icons,
  style,
  ...props
}: CalmLensCommentsProps): ReactNode {
  const autoSize = useAutoSizeStyle(style);
  const { resolvedToken, pending, requestsTokens, refresh } = useResolvedCommentsToken({
    projectId: props.projectId,
    token,
    getToken,
    tokenUrl,
  });
  if (pending) return null;
  return (
    <NativeComments
      {...props}
      theme={themeProp(theme)}
      icons={iconsProp(icons)}
      token={resolvedToken}
      requestsTokens={requestsTokens}
      onTokenRequest={(event: Event<{ requestId: string }>) =>
        answerText(event.nativeEvent.requestId, requestsTokens ? refresh : undefined)
      }
      onCommentPosted={(event: Event<PostedComment>) => onCommentPosted?.(event.nativeEvent)}
      autoSize={Platform.OS === "ios" ? autoSize.autoSize : undefined}
      onAutoSize={autoSize.onAutoSize}
      style={autoSize.resolvedStyle}
    />
  );
}

/**
 * A reviews section: aggregated star ratings, a 5→1 breakdown histogram that filters reviews,
 * photo and verified filters, sorting, an accessible star picker, headline and body inputs,
 * verified purchase badges, helpful votes, optional replies, and live updates.
 */
export function CalmLensReviews({
  token,
  getToken,
  tokenUrl,
  onReviewPosted,
  theme,
  icons,
  style,
  ...props
}: CalmLensReviewsProps): ReactNode {
  const autoSize = useAutoSizeStyle(style);
  const { resolvedToken, pending, requestsTokens, refresh } = useResolvedCommentsToken({
    projectId: props.projectId,
    token,
    getToken,
    tokenUrl,
  });
  if (pending) return null;
  return (
    <NativeReviews
      {...props}
      theme={themeProp(theme)}
      icons={iconsProp(icons)}
      token={resolvedToken}
      requestsTokens={requestsTokens}
      onTokenRequest={(event: Event<{ requestId: string }>) =>
        answerText(event.nativeEvent.requestId, requestsTokens ? refresh : undefined)
      }
      onReviewPosted={(event: Event<PostedReview>) => onReviewPosted?.(event.nativeEvent)}
      autoSize={Platform.OS === "ios" ? autoSize.autoSize : undefined}
      onAutoSize={autoSize.onAutoSize}
      style={autoSize.resolvedStyle}
    />
  );
}

/** Runs the app's picker for a view's request and hands the files back; none when it fails. */
function answerPick(
  { requestId, source, multiple, accept }: { requestId: string } & PickRequest,
  pick: ((request: PickRequest) => Promise<readonly PickedFile[] | null | undefined>) | undefined,
): void {
  Promise.resolve(pick?.({ source, multiple, accept })).then(
    (files) => CalmLens.resolvePick(requestId, files ? [...files] : null),
    () => CalmLens.resolvePick(requestId, null),
  );
}

/**
 * The token as a string: waits for an initial async `getToken` or `tokenUrl` request to resolve
 * before mounting as signed-out, keeps the latest `getToken` callback in a ref, and re-evaluates
 * it when native requests a fresh token on Retry or session/token invalidation.
 */
function useResolvedCommentsToken({
  projectId,
  token,
  getToken,
  tokenUrl,
}: {
  projectId: string;
  token: string | null | undefined;
  getToken: (() => Promise<string | null>) | undefined;
  tokenUrl: string | undefined;
}): CommentsTokenState & {
  requestsTokens: boolean;
  refresh: () => Promise<string | null>;
} {
  const hasGetToken = getToken !== undefined;
  const hasAsyncSource = hasAsyncCommentsTokenSource({ token, getToken, tokenUrl });
  const getterRef = useRef(getToken);
  getterRef.current = getToken;

  const [state, setState] = useState<CommentsTokenState>(() => ({
    resolvedToken: hasAsyncSource ? null : (token ?? null),
    pending: hasAsyncSource,
  }));
  const controllerRef = useRef<ReturnType<typeof createCommentsTokenController> | null>(null);

  useEffect(() => {
    const controller = createCommentsTokenController(
      {
        projectId,
        token,
        getToken: hasGetToken ? () => getterRef.current?.() ?? Promise.resolve(null) : undefined,
        tokenUrl,
      },
      fetchTokenFromUrl,
      setState,
    );
    controllerRef.current = controller;
    if (!hasAsyncSource) {
      return () => {
        controller.dispose();
        if (controllerRef.current === controller) controllerRef.current = null;
      };
    }
    void controller.loadInitial();
    return () => {
      controller.dispose();
      if (controllerRef.current === controller) controllerRef.current = null;
    };
  }, [hasAsyncSource, hasGetToken, projectId, token, tokenUrl]);

  const refresh = useCallback(async (): Promise<string | null> => {
    if (!hasAsyncSource) return token ?? null;
    if (controllerRef.current) return controllerRef.current.refresh();
    return getterRef.current
      ? ((await getterRef.current()) ?? null)
      : tokenUrl
        ? await fetchTokenFromUrl(tokenUrl, { projectId })
        : null;
  }, [hasAsyncSource, projectId, token, tokenUrl]);

  if (!hasAsyncSource) {
    return {
      resolvedToken: token ?? null,
      pending: false,
      requestsTokens: false,
      refresh,
    };
  }
  return { ...state, requestsTokens: true, refresh };
}

/**
 * Uploads files through an uploader and shows each one's progress and outcome: its moderation
 * decision when the uploader reveals decisions, else that it was submitted. Runs the uploader's
 * human check when it asks for one.
 */
export function CalmLensUploader({
  getToken,
  tokenUrl,
  pick,
  onUploaded,
  onRejected,
  onFailed,
  theme,
  icons,
  style,
  ...props
}: CalmLensUploaderProps): ReactNode {
  const autoSize = useAutoSizeStyle(style);
  const tokenSource = resolveTokenSource(
    getToken,
    tokenUrl,
    props.projectId ? { projectId: props.projectId, uploaderId: props.uploaderId } : { uploaderId: props.uploaderId },
  );
  return (
    <NativeUploader
      {...props}
      theme={themeProp(theme)}
      icons={iconsProp(icons)}
      requestsTokens={tokenSource !== undefined}
      onTokenRequest={(event: Event<{ requestId: string }>) =>
        answerText(event.nativeEvent.requestId, tokenSource)
      }
      picksFiles={pick !== undefined}
      onPickRequest={(event: Event<{ requestId: string } & PickRequest>) =>
        answerPick(event.nativeEvent, pick)
      }
      onUploaded={(event: Event<UploadedFile>) => onUploaded?.(event.nativeEvent)}
      onRejected={(event: Event<UploadedFile>) => onRejected?.(event.nativeEvent)}
      onFailed={(event: Event<UploadFailure>) => onFailed?.(event.nativeEvent)}
      autoSize={Platform.OS === "ios" ? autoSize.autoSize : undefined}
      onAutoSize={autoSize.onAutoSize}
      style={autoSize.resolvedStyle}
    />
  );
}

type NativeMediaSource = Omit<MediaPlayerSource, "onError" | "onLoad">;

/**
 * Shows an asset from its asset URL: images at the width that covers the view; video and audio in
 * `renderPlayer`'s player, or with a button that opens them; documents and other files with a
 * button that opens them. A signed URL that expires is replaced by a fresh one from `onExpired`.
 * Age-restricted content stays behind its notice until the viewer reveals it; content the CDN
 * refuses shows the unavailable notice.
 */
export function CalmLensAsset({
  viewerClaims,
  transform,
  onOpen,
  onExpired,
  renderPlayer,
  theme,
  icons,
  style,
  ...props
}: CalmLensAssetProps): ReactNode {
  const playerId = useId();
  const [source, setSource] = useState<NativeMediaSource | null>(null);
  const native = (
    <NativeAsset
      {...props}
      theme={themeProp(theme)}
      icons={iconsProp(icons)}
      region={viewerClaims?.region}
      ageConfirmed={viewerClaims?.ageConfirmed ?? false}
      transform={transform === undefined ? undefined : JSON.stringify(transform)}
      handlesOpen={onOpen !== undefined}
      onOpen={(event: Event<{ url: string }>) => onOpen?.(event.nativeEvent.url)}
      refreshesUrl={onExpired !== undefined}
      onExpiredRequest={(event: Event<{ requestId: string }>) =>
        answerText(event.nativeEvent.requestId, onExpired)
      }
      playerId={renderPlayer ? playerId : undefined}
      onMediaSource={(event: Event<{ source: NativeMediaSource | null }>) =>
        setSource(event.nativeEvent.source)
      }
      style={renderPlayer ? StyleSheet.absoluteFill : style}
    />
  );
  if (!renderPlayer) return native;
  return (
    <View style={style}>
      {native}
      {source && (
        <View style={StyleSheet.absoluteFill}>
          {renderPlayer({
            ...source,
            onError: (playback) =>
              void CalmLens.mediaFailed(
                playerId,
                playback?.position ?? 0,
                playback?.playing ?? false,
              ),
            onLoad: () => void CalmLens.mediaLoaded(playerId),
          })}
        </View>
      )}
    </View>
  );
}

type ViewerProps = {
  theme?: CalmLensTheme;
  style?: StyleProp<ViewStyle>;
};

export type CalmLensTextProps = ViewerProps & { text: string };
export type CalmLensSpreadsheetProps = CalmLensTextProps & {
  pageSize?: number;
  messages?: CalmLensMessageOverrides;
  icons?: CalmLensIcons;
};
export type CalmLensDocumentProps = ViewerProps & {
  /** URL of the rendered PDF. */
  src: string;
  initialPage?: number;
  messages?: CalmLensMessageOverrides;
  icons?: CalmLensIcons;
};

/** @deprecated Renamed to `CalmLensTextProps`. */
export type CalmLensTextViewerProps = CalmLensTextProps;
/** @deprecated Renamed to `CalmLensSpreadsheetProps`. */
export type CalmLensSpreadsheetViewerProps = CalmLensSpreadsheetProps;
/** @deprecated Renamed to `CalmLensDocumentProps`. */
export type CalmLensDocumentViewerProps = CalmLensDocumentProps;

export function CalmLensText({ text, theme, style }: CalmLensTextProps) {
  const autoSize = useAutoSizeStyle(style);
  return (
    <NativeViewer
      kind="text"
      text={text}
      theme={themeProp(theme)}
      autoSize={Platform.OS === "ios" ? autoSize.autoSize : undefined}
      onAutoSize={autoSize.onAutoSize}
      style={autoSize.resolvedStyle}
    />
  );
}

export function CalmLensSpreadsheet({
  text,
  pageSize = 100,
  messages,
  theme,
  icons,
  style,
}: CalmLensSpreadsheetProps) {
  const autoSize = useAutoSizeStyle(style);
  return (
    <NativeViewer
      kind="spreadsheet"
      text={text}
      pageSize={pageSize}
      messages={messages}
      theme={themeProp(theme)}
      icons={iconsProp(icons)}
      autoSize={Platform.OS === "ios" ? autoSize.autoSize : undefined}
      onAutoSize={autoSize.onAutoSize}
      style={autoSize.resolvedStyle}
    />
  );
}

export function CalmLensDocument({
  src,
  initialPage,
  messages,
  theme,
  icons,
  style,
}: CalmLensDocumentProps) {
  const autoSize = useAutoSizeStyle(style);
  return (
    <NativeViewer
      kind="document"
      src={src}
      initialPage={initialPage}
      messages={messages}
      theme={themeProp(theme)}
      icons={iconsProp(icons)}
      autoSize={Platform.OS === "ios" ? autoSize.autoSize : undefined}
      onAutoSize={autoSize.onAutoSize}
      style={autoSize.resolvedStyle}
    />
  );
}

/** @deprecated Renamed to `CalmLensText`. */
export const CalmLensTextViewer = CalmLensText;
/** @deprecated Renamed to `CalmLensSpreadsheet`. */
export const CalmLensSpreadsheetViewer = CalmLensSpreadsheet;
/** @deprecated Renamed to `CalmLensDocument`. */
export const CalmLensDocumentViewer = CalmLensDocument;

export interface CalmLensImageProps {
  src: string;
  alt?: string;
  widths?: number[];
  lens?: string;
  transform?: string | Record<string, unknown>;
  viewerClaims?: { region?: string; ageConfirmed?: boolean };
  contentMode?: "fit" | "fill";
  theme?: CalmLensTheme;
  onLoad?: () => void;
  onError?: () => void;
  style?: StyleProp<ViewStyle>;
}

/** Responsive image component backed by native SwiftUI / Compose caching & placeholder blur. */
export function CalmLensImage({
  viewerClaims,
  transform,
  onLoad,
  onError,
  theme,
  style,
  ...props
}: CalmLensImageProps): ReactNode {
  return (
    <NativeImage
      {...props}
      theme={themeProp(theme)}
      region={viewerClaims?.region}
      ageConfirmed={viewerClaims?.ageConfirmed ?? false}
      transform={transform === undefined ? undefined : JSON.stringify(transform)}
      onLoad={() => onLoad?.()}
      onError={() => onError?.()}
      style={style}
    />
  );
}

export interface CalmLensVideoProps {
  src: string;
  stream?: boolean;
  captions?: boolean;
  alt?: string;
  viewerClaims?: { region?: string; ageConfirmed?: boolean };
  messages?: CalmLensMessageOverrides;
  theme?: CalmLensTheme;
  icons?: CalmLensIcons;
  style?: StyleProp<ViewStyle>;
}

/** Video player component with adaptive HLS fallback and WebVTT captions overlay. */
export function CalmLensVideo({
  viewerClaims,
  theme,
  icons,
  style,
  ...props
}: CalmLensVideoProps): ReactNode {
  return (
    <NativeVideo
      {...props}
      theme={themeProp(theme)}
      icons={iconsProp(icons)}
      region={viewerClaims?.region}
      ageConfirmed={viewerClaims?.ageConfirmed ?? false}
      style={style}
    />
  );
}

export interface CalmLensAudioProps extends CalmLensVideoProps {
  /** Draws the waveform along the track, in place of a plain line; true by default. */
  waveform?: boolean;
}

/** Plays audio through its waveform, which seeks, with adaptive HLS fallback and WebVTT captions. */
export function CalmLensAudio({
  viewerClaims,
  theme,
  icons,
  style,
  ...props
}: CalmLensAudioProps): ReactNode {
  return (
    <NativeAudio
      {...props}
      theme={themeProp(theme)}
      icons={iconsProp(icons)}
      region={viewerClaims?.region}
      ageConfirmed={viewerClaims?.ageConfirmed ?? false}
      style={style}
    />
  );
}

/** The part that plays, in seconds. */
export interface TimelineRange {
  start: number;
  end: number;
}

type TimelineProps = {
  /** The position in seconds. */
  currentTime?: number;
  /** The length in seconds. */
  duration?: number;
  playing?: boolean;
  /**
   * Marks the part that plays. With `onRangeChange`, it has a handle at each end to trim with.
   */
  range?: TimelineRange;
  /** The shortest `range` the handles leave, in seconds; 0.1 by default. */
  minRange?: number;
  /** Leaves out the play button and the times. */
  trackOnly?: boolean;
  /** What it plays, for screen readers. */
  label?: string;
  disabled?: boolean;
  messages?: CalmLensMessageOverrides;
  theme?: CalmLensTheme;
  icons?: CalmLensIcons;
  /** The person moved to this many seconds. */
  onSeek?: (seconds: number) => void;
  /** The person pressed play (`true`) or pause. */
  onPlayingChange?: (playing: boolean) => void;
  /** The person is moving a handle. Pass the range you keep back as `range`. */
  onRangeChange?: (range: TimelineRange, moved: "start" | "end") => void;
  style?: StyleProp<ViewStyle>;
};

export type CalmLensWaveformProps = TimelineProps & {
  /** How loud the audio is along its length, from 0 to 1, as an asset's info lists them. */
  peaks?: readonly number[];
};

export type CalmLensFilmstripProps = TimelineProps & {
  /** The video's URL. */
  src: string;
};

const useTimelineProps = ({
  theme,
  icons,
  onSeek,
  onPlayingChange,
  onRangeChange,
  style,
  ...props
}: TimelineProps) => {
  const autoSize = useAutoSizeStyle(style);
  return {
    ...props,
    theme: themeProp(theme),
    icons: iconsProp(icons),
    trims: onRangeChange !== undefined,
    onSeek: (event: Event<{ seconds: number }>) => onSeek?.(event.nativeEvent.seconds),
    onPlayingChange: (event: Event<{ playing: boolean }>) =>
      onPlayingChange?.(event.nativeEvent.playing),
    onRangeChange: (event: Event<TimelineRange & { moved: "start" | "end" }>) => {
      const { start, end, moved } = event.nativeEvent;
      onRangeChange?.({ start, end }, moved);
    },
    autoSize: Platform.OS === "ios" ? autoSize.autoSize : undefined,
    onAutoSize: autoSize.onAutoSize,
    style: autoSize.resolvedStyle,
  };
};

/**
 * Audio's waveform, which is also its controls: press play, or tap or drag along it to seek. It
 * controls your own player through `currentTime`, `duration`, `playing`, `onSeek` and
 * `onPlayingChange`. `CalmLensAudio` plays an asset with one.
 */
export function CalmLensWaveform({ peaks, ...props }: CalmLensWaveformProps): ReactNode {
  return <NativeWaveform peaks={peaks} {...useTimelineProps(props)} />;
}

/**
 * A video's frames along its length, which are also its controls: press play, or tap or drag along
 * them to seek. It controls your own player, as `CalmLensWaveform` does.
 */
export function CalmLensFilmstrip({ src, ...props }: CalmLensFilmstripProps): ReactNode {
  return <NativeFilmstrip src={src} {...useTimelineProps(props)} />;
}

export interface CalmLensCropperProps {
  /** The image's URL. */
  src: string;
  /** The image's full size, when `src` is a smaller copy of it, so crops are in its own pixels. */
  imageSize?: { width: number; height: number };
  /** The crop to show. Without one, it starts with as much of the image as it can keep. */
  value?: ImageCrop | null;
  /** The only width over height to offer for a rectangle. */
  aspectRatio?: number;
  /** The shapes to offer, the first already chosen; a rectangle by default. */
  shapes?: readonly ("rectangle" | "circle")[];
  /** Names the cropper for screen readers. */
  label?: string;
  disabled?: boolean;
  messages?: CalmLensMessageOverrides;
  theme?: CalmLensTheme;
  icons?: CalmLensIcons;
  /** The crop changed, while it's dragged too. `cropTransform` makes a CDN transform of it. */
  onChange?: (crop: ImageCrop) => void;
  style?: StyleProp<ViewStyle>;
}

/**
 * Chooses what part of an image to keep: drag its corners, pick a shape, zoom, turn and mirror it.
 * `onChange` has the crop, and `cropTransform` makes a CDN transform of it, so the image can be
 * delivered cropped without uploading it again.
 */
export function CalmLensCropper({
  value,
  theme,
  icons,
  onChange,
  style,
  ...props
}: CalmLensCropperProps): ReactNode {
  const autoSize = useAutoSizeStyle(style);
  return (
    <NativeCropper
      {...props}
      value={value ? JSON.stringify(value) : undefined}
      theme={themeProp(theme)}
      icons={iconsProp(icons)}
      onChange={(event: Event<ImageCrop & { flip?: "h" | null }>) => {
        const { x, y, width, height, rotate, flip, shape } = event.nativeEvent;
        onChange?.({ x, y, width, height, rotate, ...(flip ? { flip } : {}), shape });
      }}
      autoSize={autoSize.autoSize}
      onAutoSize={autoSize.onAutoSize}
      style={autoSize.resolvedStyle}
    />
  );
}

/**
 * A crop as a CDN transform, to deliver the image cropped without uploading it again. Add a `width`
 * or a `format` as you would to any other. A circle's corners are transparent, in formats that can be.
 */
export const cropTransform = ({
  x,
  y,
  width,
  height,
  rotate,
  flip,
  shape,
}: ImageCrop): ImageTransformOptions => ({
  trim: { left: x, top: y, width, height },
  ...(rotate ? { rotate } : {}),
  ...(flip ? { flip } : {}),
  ...(shape === "circle" ? { radius: "max" as const } : {}),
});

export interface CalmLensPageStripProps {
  /** The PDF's URL. */
  src: string;
  /** The pages to keep, in order, from 1. Defaults to all of them. */
  pages?: readonly number[];
  /** The page that is shown elsewhere, such as in a preview. */
  selected?: number;
  /** Turns the pages it keeps clockwise. */
  rotate?: 0 | 90 | 180 | 270;
  /** Names the pages for screen readers. */
  label?: string;
  disabled?: boolean;
  messages?: CalmLensMessageOverrides;
  theme?: CalmLensTheme;
  icons?: CalmLensIcons;
  /** Pages were moved, left out or added back. Without it, pages can only be picked. */
  onPagesChange?: (pages: number[]) => void;
  onSelect?: (page: number) => void;
  style?: StyleProp<ViewStyle>;
}

/**
 * A PDF's pages in a row. With `onPagesChange` they can be dragged into order, left out and added
 * back, and `onSelect` says which one was picked.
 */
export function CalmLensPageStrip({
  theme,
  icons,
  onPagesChange,
  onSelect,
  style,
  ...props
}: CalmLensPageStripProps): ReactNode {
  const autoSize = useAutoSizeStyle(style);
  return (
    <NativePageStrip
      {...props}
      theme={themeProp(theme)}
      icons={iconsProp(icons)}
      changes={onPagesChange !== undefined}
      onPagesChange={(event: Event<{ pages: number[] }>) => onPagesChange?.(event.nativeEvent.pages)}
      onSelect={(event: Event<{ page: number }>) => onSelect?.(event.nativeEvent.page)}
      autoSize={Platform.OS === "ios" ? autoSize.autoSize : undefined}
      onAutoSize={autoSize.onAutoSize}
      style={autoSize.resolvedStyle}
    />
  );
}

export interface ComposerSubmission {
  text: string;
  assetIds: string[];
  files: { name: string; contentType: string }[];
}

export interface CalmLensComposerProps {
  defaultValue?: string;
  placeholder?: string;
  maxLength?: number;
  allowEmpty?: boolean;
  clearOnSubmit?: boolean;
  accept?: string[];
  multiple?: boolean;
  maxFiles?: number;
  attachments?: boolean;
  projectId?: string;
  uploaderId?: string;
  token?: string;
  getToken?: () => Promise<string>;
  tokenUrl?: string;
  baseUrl?: string;
  cdnBaseUrl?: string;
  messages?: CalmLensMessageOverrides;
  theme?: CalmLensTheme;
  icons?: CalmLensIcons;
  onSubmit: (submission: ComposerSubmission) => void;
  onCancel?: () => void;
  style?: StyleProp<ViewStyle>;
}

/** Native multiline text and media composer with optional direct CalmLens attachment uploads. */
export function CalmLensComposer({
  getToken,
  tokenUrl,
  onSubmit,
  onCancel,
  theme,
  icons,
  style,
  ...props
}: CalmLensComposerProps): ReactNode {
  const autoSize = useAutoSizeStyle(style);
  const tokenSource = resolveTokenSource(
    getToken,
    tokenUrl,
    props.projectId ? { projectId: props.projectId } : { uploaderId: props.uploaderId },
  );
  return (
    <NativeComposer
      {...props}
      theme={themeProp(theme)}
      icons={iconsProp(icons)}
      requestsTokens={tokenSource !== undefined}
      onTokenRequest={(event: Event<{ requestId: string }>) =>
        answerText(event.nativeEvent.requestId, tokenSource)
      }
      cancellable={onCancel !== undefined}
      onSubmit={(event: Event<ComposerSubmission>) => onSubmit(event.nativeEvent)}
      onCancel={() => onCancel?.()}
      autoSize={Platform.OS === "ios" ? autoSize.autoSize : undefined}
      onAutoSize={autoSize.onAutoSize}
      style={autoSize.resolvedStyle}
    />
  );
}

/** Options for the chat's message box. */
export interface ChatComposerOptions {
  /** The text the box starts with. A later change to it does nothing. */
  defaultValue?: string;
  placeholder?: string;
  maxLength?: number;
  /** Whether it takes files. They upload through `uploaderId` before `onSend`, which gets their asset IDs. */
  attachments?: boolean;
  accept?: string[];
  multiple?: boolean;
  maxFiles?: number;
  projectId?: string;
  uploaderId?: string;
  token?: string;
  getToken?: () => Promise<string>;
  tokenUrl?: string;
  /** The composer's own messages, such as `attach` and `tooManyAttachments`. */
  messages?: CalmLensMessageOverrides;
}

export interface CalmLensChatProps {
  /** The messages, oldest first. They come from your own chat service, so pass new ones as they arrive. */
  items: readonly ChatItem[];
  /** Accessible name of the list of messages, such as `Chat with Sam`. */
  label?: string;
  /** Shows a button that loads earlier messages. */
  hasOlder?: boolean;
  /** Who's typing. */
  typing?: readonly string[];
  disabled?: boolean;
  /** Options for the message box. It takes files with `attachments: true`. */
  composer?: ChatComposerOptions;
  /** The emoji offered with `onReact`, five common ones by default. Each has a name of its own. */
  reactionChoices?: readonly ChatReactionChoice[];
  messages?: CalmLensMessageOverrides;
  theme?: CalmLensTheme;
  icons?: CalmLensIcons;
  /**
   * Sends a message through your server. An error keeps what was written and shows its message.
   * Without `onSend` there's no message box.
   */
  onSend?: (message: ComposerSubmission) => void | Promise<void>;
  /** Sends a failed message again. */
  onRetry?: (item: ChatItem) => void | Promise<void>;
  /** The reader chose to see a covered message. Return its content if you held it back. */
  onReveal?: (item: ChatItem) => undefined | ChatRevealed | void | Promise<undefined | ChatRevealed | void>;
  onReport?: (item: ChatItem) => void;
  /** The reader reacted to someone else's message, or took their reaction back (`null`). */
  onReact?: (item: ChatItem, emoji: string | null) => void | Promise<void>;
  onLoadOlder?: () => void | Promise<void>;
  /** The reader is typing. Called at most every three seconds. */
  onTyping?: () => void;
  /** Give it a height, such as `flex: 1`: its messages scroll within it. */
  style?: StyleProp<ViewStyle>;
}

/**
 * A conversation: its messages, and a box to write one. It shows what moderation did to each
 * message, and sends and receives through your own chat service. Give it a height, such as
 * `flex: 1`: its messages scroll within it.
 */
export function CalmLensChat({
  items,
  typing,
  composer: { getToken, tokenUrl, messages: composerMessages, ...composer } = {},
  reactionChoices,
  theme,
  icons,
  onSend,
  onRetry,
  onReveal,
  onReport,
  onReact,
  onLoadOlder,
  onTyping,
  style,
  ...props
}: CalmLensChatProps): ReactNode {
  const tokenSource = resolveTokenSource(getToken, tokenUrl, { uploaderId: composer.uploaderId });
  const on =
    (run: ((item: ChatItem) => unknown) | undefined) =>
    ({ id }: { id: string }) => {
      const item = items.find((candidate) => candidate.id === id);
      return item && run?.(item);
    };
  return (
    <NativeChat
      {...props}
      items={JSON.stringify(items.map((item) => ({ ...item, sentAt: milliseconds(item.sentAt) })))}
      typing={typing ? [...typing] : undefined}
      composer={JSON.stringify(composer)}
      composerMessages={composerMessages}
      reactionChoices={reactionChoices && JSON.stringify(reactionChoices)}
      theme={themeProp(theme)}
      icons={iconsProp(icons)}
      callbacks={given({ onSend, onRetry, onReveal, onReport, onReact, onLoadOlder, onTyping })}
      requestsTokens={tokenSource !== undefined}
      onTokenRequest={(event: Event<{ requestId: string }>) =>
        answerText(event.nativeEvent.requestId, tokenSource)
      }
      onCall={(event: NativeCall) =>
        answerCall(event, {
          onSend,
          onRetry: on(onRetry),
          onReveal: on(onReveal),
          onReport: on(onReport),
          onReact: ({ id, emoji }: { id: string; emoji: string | null }) =>
            on(onReact && ((item) => onReact(item, emoji ?? null)))({ id }),
          onLoadOlder: () => onLoadOlder?.(),
          onTyping: () => onTyping?.(),
        })
      }
      style={style}
    />
  );
}

export interface CalmLensReportDialogProps<S = unknown> {
  /** Opens and closes the dialog. Each time it opens the form is empty. */
  open: boolean;
  /** What's being reported, such as an asset ID. It's passed back to `onReport`. */
  subject?: S;
  /** Your own reasons, in place of the usual ones. */
  reasons?: readonly ReportReason[];
  /** The longest note, in characters. Defaults to 1,000. */
  noteMaxLength?: number;
  messages?: CalmLensMessageOverrides;
  theme?: CalmLensTheme;
  icons?: CalmLensIcons;
  /** Sends the report through your server. An error keeps the dialog open and shows its message. */
  onReport: (report: ReportSubmission<S>) => void | Promise<void>;
  /** Called however the dialog closes. Set `open` to `false` here. */
  onClose: () => void;
}

/** A dialog where someone says what's wrong with a post, a message or a person. */
export function CalmLensReportDialog<S = unknown>({
  open,
  subject,
  reasons,
  theme,
  icons,
  onReport,
  onClose,
  ...props
}: CalmLensReportDialogProps<S>): ReactNode {
  return (
    <NativeReportDialog
      {...props}
      open={open}
      reasons={reasons ? JSON.stringify(reasons) : undefined}
      theme={themeProp(theme)}
      icons={iconsProp(icons)}
      onCall={(event: NativeCall) =>
        answerCall(event, {
          onReport: (report: { reason: string; note: string }) => onReport({ ...report, subject }),
        })
      }
      onClose={() => onClose()}
      style={styles.dialog}
    />
  );
}

export interface CalmLensPhotoEditorProps {
  /** The saved photos, in order. The first is the main photo. */
  photos: readonly EditorPhoto[];
  /** The uploader new photos go through. */
  uploaderId: string;
  /** The project ID (`proj_…`), used to load the project theme and human check. */
  projectId?: string;
  /** How many photos there can be. Defaults to 6. */
  maxPhotos?: number;
  /** Accessible name of the list of photos. */
  label?: string;
  disabled?: boolean;
  /** The MIME types to offer; `image/*` by default. */
  accept?: string[];
  /** A client token (`clct_…`) your server signed (`clientTokens.sign`), when the uploader needs one. */
  token?: string;
  /** Fetches a new client token from your server for each upload, instead of `token`. */
  getToken?: () => Promise<string>;
  /** An endpoint on your server that answers a `POST` with `{ token }`. */
  tokenUrl?: string;
  baseUrl?: string;
  cdnBaseUrl?: string;
  /** The editor's text, and any of the uploader's, such as `face-detection/too-few`. */
  messages?: CalmLensMessageOverrides;
  theme?: CalmLensTheme;
  icons?: CalmLensIcons;
  /** Opens your app's picker in place of the system's; resolves with none when the person cancels. */
  pick?: (request: PickRequest) => Promise<readonly PickedFile[] | null | undefined>;
  /**
   * Lets uploads carry on after the person leaves the screen or the app; false by default, and ignored
   * on the web. When the editor opens again it shows those still uploading, and gives `onAdd` those
   * that finished. Your client tokens must name the end user (`author`), your server must accept the
   * same asset twice, and `backgroundUploads.clear()` must be called when someone signs out.
   */
  background?: boolean;
  /**
   * An upload finished and wasn't refused. Save it, then pass it in `photos`. Its `decision` can
   * still be pending.
   */
  onAdd?: (upload: UploadedFile) => void | Promise<void>;
  onRemove?: (photo: EditorPhoto) => void | Promise<void>;
  /** Saves a new order. An error puts the old one back and shows its message. */
  onReorder?: (ids: string[]) => void | Promise<void>;
  style?: StyleProp<ViewStyle>;
}

/**
 * A profile's photos: add, remove and reorder them, with each one checked as it uploads. The first
 * is the main photo.
 */
export function CalmLensPhotoEditor({
  photos,
  getToken,
  tokenUrl,
  theme,
  icons,
  pick,
  onAdd,
  onRemove,
  onReorder,
  style,
  ...props
}: CalmLensPhotoEditorProps): ReactNode {
  const autoSize = useAutoSizeStyle(style);
  const tokenSource = resolveTokenSource(
    getToken,
    tokenUrl,
    props.projectId ? { projectId: props.projectId, uploaderId: props.uploaderId } : { uploaderId: props.uploaderId },
  );
  return (
    <NativePhotoEditor
      {...props}
      photos={JSON.stringify(photos)}
      theme={themeProp(theme)}
      icons={iconsProp(icons)}
      callbacks={given({ onAdd, onRemove, onReorder })}
      requestsTokens={tokenSource !== undefined}
      onTokenRequest={(event: Event<{ requestId: string }>) =>
        answerText(event.nativeEvent.requestId, tokenSource)
      }
      picksFiles={pick !== undefined}
      onPickRequest={(event: Event<{ requestId: string } & PickRequest>) =>
        answerPick(event.nativeEvent, pick)
      }
      onCall={(event: NativeCall) =>
        answerCall(event, {
          onAdd,
          onRemove: ({ id }: { id: string }) => {
            const photo = photos.find((candidate) => candidate.id === id);
            return photo && onRemove?.(photo);
          },
          onReorder: ({ ids }: { ids: string[] }) => onReorder?.(ids),
        })
      }
      autoSize={Platform.OS === "ios" ? autoSize.autoSize : undefined}
      onAutoSize={autoSize.onAutoSize}
      style={autoSize.resolvedStyle}
    />
  );
}

export interface CalmLensReviewQueueProps {
  /** Reads waiting items from your server, oldest first. Check there that the caller is a reviewer. */
  load: (cursor?: string) => Promise<ReviewQueuePage>;
  /** Records a decision through your server. An error keeps the item and shows its message. */
  onDecide: (item: ReviewQueueItem, verdict: ReviewQueueVerdict) => void | Promise<void>;
  /** The decisions reviewers can make. Defaults to all four. */
  decisions?: readonly ReviewQueueDecision[];
  /** Covers pictures and videos until the reviewer chooses to look. Defaults to `true`. */
  coverMedia?: boolean;
  /** The longest note, in characters. Defaults to 1,499, the most CalmLens keeps. */
  noteMaxLength?: number;
  messages?: CalmLensMessageOverrides;
  theme?: CalmLensTheme;
  icons?: CalmLensIcons;
  style?: StyleProp<ViewStyle>;
}

/**
 * Shows your reviewers one waiting item at a time, and records what they decide. It reads and
 * decides through your server, so no API key reaches the device. It grows to fit the item, so put
 * it in a `ScrollView`.
 */
export function CalmLensReviewQueue({
  load,
  onDecide,
  decisions,
  theme,
  icons,
  style,
  ...props
}: CalmLensReviewQueueProps): ReactNode {
  const autoSize = useAutoSizeStyle(style);
  // What `load` returned, to hand `onDecide` the app's own item.
  const items = useRef(new Map<string, ReviewQueueItem>());
  return (
    <NativeReviewQueue
      {...props}
      decisions={decisions ? [...decisions] : undefined}
      theme={themeProp(theme)}
      icons={iconsProp(icons)}
      onCall={(event: NativeCall) =>
        answerCall(event, {
          load: async ({ cursor }: { cursor?: string | null }) => {
            const page = await load(cursor ?? undefined);
            for (const item of page.items) items.current.set(item.id, item);
            return {
              ...page,
              items: page.items.map((item) => ({ ...item, queuedAt: milliseconds(item.queuedAt) })),
            };
          },
          onDecide: async ({ id, decision, note }: { id: string } & ReviewQueueVerdict) => {
            const item = items.current.get(id);
            if (item) await onDecide(item, { decision, note });
            items.current.delete(id);
          },
        })
      }
      autoSize={Platform.OS === "ios" ? autoSize.autoSize : undefined}
      onAutoSize={autoSize.onAutoSize}
      style={autoSize.resolvedStyle}
    />
  );
}

const styles = StyleSheet.create({
  // The dialog shows over the app, from a view that takes no room in it.
  dialog: { position: "absolute", width: 0, height: 0 },
});
