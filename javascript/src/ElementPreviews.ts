// Light DOM to place inside a custom element before the browser upgrades it.
// No callbacks, token values or session information are serialized.
import { assetAlt, getAssetView } from "./ui/Asset";
import { escapeHtml } from "./ui/EscapeHtml";
import { getImageView, type ImageOptions } from "./ui/Image";
import { resolveMessages } from "./ui/Messages";
import type { AssetProps, UploaderProps } from "./ui/Props";
import {
  renderCommentsPreview,
  renderComposerPreview,
  renderPickerPreview,
  renderReviewsPreview,
  renderViewerPreview,
} from "./ui/ServerPreview";
import { getVideoView, type VideoOptions } from "./ui/Video";

export {
  renderCommentsPreview,
  renderComposerPreview,
  renderPickerPreview,
  renderReviewsPreview,
  renderViewerPreview,
};

const url = (src: string) => (/^(?:https?:\/\/|\/)/i.test(src) ? escapeHtml(src) : "");

const image = (options: ImageOptions) => {
  const view = getImageView(options);
  const srcset = view.srcSet ? ` srcset="${escapeHtml(view.srcSet)}"` : "";
  const sizes = view.sizes ? ` sizes="${escapeHtml(view.sizes)}"` : "";
  const dims =
    (view.width ? ` width="${view.width}"` : "") + (view.height ? ` height="${view.height}"` : "");
  return `<img loading="${view.loading}" decoding="${view.decoding}" src="${url(view.src)}"${srcset}${sizes}${dims} alt="${escapeHtml(options.alt)}">`;
};

const video = (options: VideoOptions) => {
  const view = getVideoView(options);
  const poster = view.poster ? ` poster="${url(view.poster)}"` : "";
  const crossorigin = view.captions ? ' crossorigin="anonymous"' : "";
  const track = view.captions
    ? `<track kind="captions" src="${url(view.captions.src)}" srclang="${escapeHtml(view.captions.language ?? "")}" label="${escapeHtml(view.captions.label ?? "")}" default>`
    : "";
  return `<video controls playsinline preload="metadata" src="${view.stream ? "" : url(view.src)}"${poster}${crossorigin}>${track}</video>`;
};

export const renderImagePreview = (options: ImageOptions) => image(options);

export const renderVideoPreview = (options: VideoOptions) => video(options);

export const renderUploaderPreview = (options: Pick<UploaderProps, "multiple" | "messages">) => {
  const m = resolveMessages(options.messages);
  const label = escapeHtml(options.multiple ? m.chooseFiles : m.chooseFile);
  return `<div data-cl-part="dropzone"><div data-cl-part="dropzone-text"><p data-cl-part="dropzone-title">${escapeHtml(m.dropzoneTitle)}</p></div><div data-cl-part="dropzone-actions"><button type="button" disabled>${label}</button></div></div>`;
};

export function renderAssetPreview(options: AssetProps) {
  const { src, info, viewerClaims } = options;
  const view = getAssetView(options, { src, info });
  const alt = assetAlt(options.alt, info);
  const messages = resolveMessages(options.messages);
  switch (view.kind) {
    case "website":
    case "image":
      return image({
        src: view.src,
        alt,
        widths: options.image?.widths,
        sizes: options.image?.sizes,
      });
    case "video":
      return video({
        src: view.src,
        poster: view.poster ?? false,
        stream: options.video?.stream,
        captions: Boolean(view.captions),
        captionsLanguage: view.captions?.language,
        viewerClaims,
      });
    case "audio":
      return `<audio controls src="${url(view.src)}"></audio>`;
    case "text":
    case "document":
      return src && info
        ? renderViewerPreview(view.kind, {
            src,
            asset: info,
            label: alt,
            viewerClaims,
          })
        : "";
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
    case "age-restricted":
      return `<p>${escapeHtml(messages.sensitiveTitle)}</p>`;
    case "unavailable":
      return `<p>${escapeHtml(messages.unavailable)}</p>`;
    default:
      return escapeHtml(options.alt ?? "");
  }
}
