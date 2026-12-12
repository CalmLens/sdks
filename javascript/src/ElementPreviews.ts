// Light DOM to place inside a custom element before the browser upgrades it.
// No callbacks, token values or session information are serialized.
import { assetAlt, getAssetView } from "./ui/Asset";
import { escapeHtml } from "./ui/EscapeHtml";
import { getImageView, type ImageOptions } from "./ui/Image";
import { resolveMessages } from "./ui/Messages";
import type { AssetProps, UploaderProps } from "./ui/Props";
import { renderViewerPreview } from "./ui/ServerPreview";
import { getVideoView, type VideoOptions } from "./ui/Video";

const url = (src: string) => (/^https?:\/\//i.test(src) ? escapeHtml(src) : "");
const image = (src: string, alt: string) => `<img src="${url(src)}" alt="${escapeHtml(alt)}">`;
const video = (src: string, poster?: string) =>
  `<video controls preload="metadata" src="${url(src)}"${poster ? ` poster="${url(poster)}"` : ""}></video>`;

export const renderImagePreview = (options: ImageOptions) =>
  image(getImageView(options).src, options.alt);
export const renderVideoPreview = (options: VideoOptions) => {
  const view = getVideoView(options);
  return video(view.src, view.poster);
};
export const renderUploaderPreview = (options: Pick<UploaderProps, "multiple" | "messages">) => {
  const m = resolveMessages(options.messages);
  return `<button type="button" disabled>${escapeHtml(options.multiple ? m.chooseFiles : m.chooseFile)}</button>`;
};

export function renderAssetPreview(options: AssetProps) {
  const { src, info, viewerClaims } = options;
  const view = getAssetView(options, { src, info });
  const alt = assetAlt(options.alt, info);
  switch (view.kind) {
    case "website":
    case "image":
      return image(view.src, alt);
    case "video":
      return video(view.src, view.poster);
    case "audio":
      return `<audio controls src="${url(view.src)}"></audio>`;
    case "text":
    case "document":
    case "spreadsheet":
      return src && info
        ? renderViewerPreview(view.kind, {
            src,
            asset: info,
            label: alt,
            viewerClaims,
            ...options.spreadsheet,
          })
        : "";
    case "unavailable":
    case "age-restricted":
      return escapeHtml(resolveMessages(options.messages).unavailable);
    default:
      return escapeHtml(options.alt ?? "");
  }
}
