// Light DOM to place inside a custom element before the browser upgrades it.
// No callbacks, token values or session information are serialized.
import { assetAlt, getAssetAspectRatio, getAssetView } from "./ui/Asset";
import { drawAssetContent, drawPlaceholder } from "./ui/AssetContent";
import { isMountedViewerKind } from "./ui/AssetViewerMount";
import { type AudioOptions, type AudioView, getAudioView } from "./ui/Audio";
import { escapeHtml } from "./ui/EscapeHtml";
import { toInputAccept } from "./ui/FileAccept";
import { fileIconMarkup } from "./ui/FileIcons";
import { getImageView, type ImageOptions } from "./ui/Image";
import { resolveLocaleMessages } from "./ui/Locale";
import { describeUploader, resolveMessages } from "./ui/Messages";
import { drawPlayer } from "./ui/Player";
import { ASSET_FILE_ICON_SIZE, type AssetProps, type UploaderProps } from "./ui/Props";
import { attributesHtml, type Markup, serverDraw } from "./ui/ServerHtml";
import {
  renderCommentsPreview,
  renderComposerPreview,
  renderFilmstripPreview,
  renderPhotoEditorPreview,
  renderPickerPreview,
  renderReportDialogPreview,
  renderReviewQueuePreview,
  renderReviewsPreview,
  renderViewerPreview,
  renderWaveformPreview,
} from "./ui/ServerPreview";
import { styleText } from "./ui/ServerTheme";
import { drawUploader } from "./ui/UploaderContent";
import { uploaderModalParts } from "./ui/UploaderModal";
import { getVideoView, type VideoOptions, type VideoView } from "./ui/Video";
import { viewerServerRoot } from "./ui/viewers/Preview";
import { drawWaveformWidget } from "./ui/waveform/Widget";

export {
  renderCommentsPreview,
  renderComposerPreview,
  renderFilmstripPreview,
  renderPhotoEditorPreview,
  renderPickerPreview,
  renderReportDialogPreview,
  renderReviewQueuePreview,
  renderReviewsPreview,
  renderViewerPreview,
  renderWaveformPreview,
};

const safeUrl = (src: string) => (/^(?:https?:\/\/|\/)/i.test(src) ? src : "");
const url = (src: string) => escapeHtml(safeUrl(src));

const image = (options: ImageOptions) => {
  const view = getImageView(options);
  const srcset = view.srcSet ? ` srcset="${escapeHtml(view.srcSet)}"` : "";
  const sizes = view.sizes ? ` sizes="${escapeHtml(view.sizes)}"` : "";
  const dims =
    (view.width ? ` width="${view.width}"` : "") + (view.height ? ` height="${view.height}"` : "");
  const loading = view.loading ? ` loading="${view.loading}"` : "";
  return `<img${loading} decoding="${view.decoding}" src="${url(view.src)}"${srcset}${sizes}${dims} alt="${escapeHtml(options.alt)}">`;
};

/** The player's own options, beyond what it plays. */
export interface VideoPreviewOptions {
  /** Defaults to `true`. CalmLens's own (`"custom"`) are drawn once script runs. */
  controls?: boolean | "custom";
  autoPlay?: boolean;
  muted?: boolean;
  loop?: boolean;
  width?: number;
  height?: number;
  /** Names the video for screen readers. */
  label?: string;
}

/** The player's own options, beyond what it plays. */
export type AudioPreviewOptions = Omit<VideoPreviewOptions, "width" | "height">;

/** A URL a server may write into the page. */
const safeView = <V extends VideoView | AudioView>(view: V): V => {
  const safe = { ...view, src: safeUrl(view.src) };
  if ("poster" in safe && safe.poster) safe.poster = safeUrl(safe.poster);
  if ("waveformUrl" in safe && safe.waveformUrl) safe.waveformUrl = safeUrl(safe.waveformUrl);
  if (safe.captions) safe.captions = { ...safe.captions, src: safeUrl(safe.captions.src) };
  return safe;
};

const player = (
  view: VideoView | AudioView,
  options: VideoPreviewOptions,
  attributes?: Record<string, string | number | undefined>,
) =>
  drawPlayer(
    serverDraw,
    view,
    { ...options, controls: (options.controls ?? true) === true },
    attributes,
  );

const video = (options: VideoOptions & VideoPreviewOptions) =>
  String(
    player(safeView(getVideoView(options)), options, {
      "data-cl-widget": "video",
      width: options.width,
      height: options.height,
    }),
  );

const audio = (options: AudioOptions & AudioPreviewOptions) => {
  const view = safeView(getAudioView(options));
  const waveform = options.waveform !== false;
  return String(
    serverDraw.el("div", { "data-cl-widget": "audio" }, [
      waveform &&
        drawWaveformWidget(serverDraw, {
          peaks: options.peaks,
          label: options.label,
          trackOnly: options.controls === false,
          messages: options.messages,
          locale: options.locale,
          icons: options.icons,
        }),
      player(view, { ...options, controls: !waveform && options.controls !== false }),
    ]),
  );
};

export const renderImagePreview = (options: ImageOptions) => image(options);

export const renderVideoPreview = (options: VideoOptions & VideoPreviewOptions) => video(options);

export const renderAudioPreview = (options: AudioOptions & AudioPreviewOptions) => audio(options);

/** An uploader with nothing in it yet, as an element shows it. */
export const renderUploaderPreview = (
  options: Pick<
    UploaderProps,
    | "accept"
    | "byType"
    | "camera"
    | "capture"
    | "disabled"
    | "icons"
    | "maxFileSize"
    | "maxFileSizeInBytes"
    | "locale"
    | "messages"
    | "modal"
    | "multiple"
    | "triggerLabel"
  >,
): string => {
  const messages = resolveMessages(
    resolveLocaleMessages("uploader", options.locale, options.messages),
  );
  const view = describeUploader({ items: [], busy: false }, options, messages);
  if (options.modal) {
    return String(
      serverDraw.el("button", { ...uploaderModalParts.trigger, disabled: options.disabled }, [
        options.triggerLabel ?? view.chooseLabel,
      ]),
    );
  }
  return drawUploader(serverDraw, {
    ...options,
    accept: toInputAccept(options.accept),
    view,
    messages,
  }).join("");
};

/**
 * The asset, from its `info`, in an element with the size and state the browser's would have.
 * What script draws or plays says it's loading.
 */
export function renderAssetPreview(options: AssetProps): string {
  const { src, info, viewerClaims, fit, icons, image: images, video: media } = options;
  const view = getAssetView(options, { src, info });
  const alt = assetAlt(options.alt, info);
  const lazy = options.lazy ?? true;
  let state: string = view.kind === "unavailable" ? "error" : "loading";
  // Without script nothing says it has loaded, which is what shows it.
  if (["image", "website", "video", "audio"].includes(view.kind)) state = "loaded";
  const content = drawAssetContent(serverDraw, view, {
    alt,
    messages: resolveMessages(resolveLocaleMessages("uploader", options.locale, options.messages)),
    icons,
    name: info?.name ?? undefined,
    sizes: images?.sizes,
    lazy,
    fetchPriority: options.fetchPriority,
    duration: info?.content?.durationSeconds ?? undefined,
    controls: media?.controls ?? true,
    autoPlay: media?.autoPlay,
    muted: media?.muted,
    loop: media?.loop,
  }) as (Markup | string | undefined)[];
  if (view.kind === "file") {
    (content[0] as Markup).append(
      fileIconMarkup({ family: view.icon, extension: "" }, ASSET_FILE_ICON_SIZE, icons),
    );
  } else if (src && info && isMountedViewerKind(view.kind)) {
    const viewer = {
      src,
      asset: info,
      label: alt,
      viewerClaims,
      icons,
      ...(view.kind === "spreadsheet" ? options.spreadsheet : {}),
    };
    const attributes = { "data-cl-part": "asset-viewer", ...viewerServerRoot(view.kind, viewer) };
    state = attributes["data-cl-state"];
    content[0] = `<div${attributesHtml(attributes)}>${renderViewerPreview(view.kind, viewer)}</div>`;
  }
  const placeholder = view.kind === "age-restricted" && drawPlaceholder(serverDraw, view);
  const ratio = getAssetAspectRatio(view, info, options.aspectRatio);
  const averageColor = info?.content?.preview?.averageColor;
  const attributes = {
    "data-cl-widget": "asset",
    role: "figure",
    "data-cl-kind": view.kind,
    "data-cl-state": state,
    "data-cl-sized": Boolean(ratio),
    "aria-busy": view.kind === "pending",
    style: styleText({
      ...(ratio ? { "aspect-ratio": String(ratio) } : {}),
      ...(averageColor ? { "--calmlens-average-color": averageColor } : {}),
      ...(fit ? { "--calmlens-fit": fit } : {}),
    }),
  };
  return `<div${attributesHtml(attributes)}>${[placeholder, ...content].filter(Boolean).join("")}</div>`;
}
