// What `CalmLensVideo` plays, in every binding: the asset's adaptive (HLS) stream through
// `MediaStreamPlayer`, falling back to its rendered file, with its preview still as the poster
// and its captions as a `<track>`.
// Built from the asset URL alone, with no `/info` request first. Framework-free and DOM-free.

import { appendAssetLocation, assetUrlOf, toUrlViewerClaims } from "../client/CalmLensCdn";
import type { ViewerClaims } from "../client/CalmLensTypes";
import type { AssetView } from "./Asset";
import type { WidgetClassNames } from "./ClassNames";
import type { WidgetIcons } from "./Icons";
import { type LocaleInput, resolveLocaleMessages } from "./Locale";
import { type CalmLensMessages, resolveMessages } from "./Messages";

/** The options every binding's `CalmLensVideo` reads. */
export interface VideoOptions {
  /** The asset URL: public (`cdn.getAssetUrl`) or signed (`cdn.signAssetUrl`). */
  src: string;
  /**
   * The poster: the asset's preview still by default, a URL of your own, or `false` for none.
   */
  poster?: string | false;
  /**
   * Plays the adaptive stream; defaults to `true`. It plays natively where the browser plays HLS
   * (Safari and iOS), and otherwise through hls.js, which loads only then. A video without a
   * stream, and browsers with neither, play the rendered file.
   */
  stream?: boolean;
  /**
   * A named video lens, such as a trimmed or cropped version. Its own adaptive stream plays where
   * streaming is on; the first play prepares it, and the lens's file plays until it is ready.
   */
  lens?: string;
  /**
   * Shows the video's captions, when it has them, through a `<track>`; defaults to `true`. A video
   * without captions plays the same either way.
   */
  captions?: boolean;
  /** BCP 47 language tag for the captions `<track>` (`srclang`), such as `"en"`. */
  captionsLanguage?: string;
  /** Replaces the component's text, such as the captions track's label (`captions`). */
  messages?: Partial<CalmLensMessages>;
  /**
   * Optional WebVTT storyboard URL for hover preview thumbnails on the custom scrubber.
   */
  thumbnails?: string;
  /** Enables keyboard shortcuts (`Space`/`k`, `m`, `f`, `c`, arrows, `j`/`l`, `0`–`9`). Defaults to `true`. */
  keyboardShortcuts?: boolean;
  icons?: WidgetIcons;
  classNames?: WidgetClassNames;
  locale?: LocaleInput;
  /** The viewer's region and age confirmation, added to every request. */
  viewerClaims?: ViewerClaims;
}

/** The video `CalmLensVideo` plays, as the view `MediaStreamPlayer.update` reads. */
export type VideoView = Extract<AssetView, { kind: "video" }>;

export const getVideoView = (options: VideoOptions): VideoView => {
  const base = assetUrlOf(options.src);
  let claims: ViewerClaims | undefined;
  try {
    const raw = new URLSearchParams(options.src.split("?", 2)[1] ?? "").get("viewerClaims");
    claims = toUrlViewerClaims(options.viewerClaims ?? (raw ? JSON.parse(raw) : undefined));
  } catch {}
  return {
    kind: "video",
    src: appendAssetLocation(base, { lens: options.lens, viewerClaims: claims }),
    stream:
      options.stream === false
        ? undefined
        : appendAssetLocation(base, { resource: "hls", lens: options.lens, viewerClaims: claims }),
    poster:
      options.poster === false
        ? undefined
        : (options.poster ??
          appendAssetLocation(base, { resource: "preview", viewerClaims: claims })),
    captions:
      options.captions === false
        ? undefined
        : {
            src: appendAssetLocation(base, { resource: "captions", viewerClaims: claims }),
            language: options.captionsLanguage,
            label: resolveMessages(
              resolveLocaleMessages("uploader", options.locale, options.messages),
            ).captions,
          },
  };
};
