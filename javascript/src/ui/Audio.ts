// What `CalmLensAudio` plays, in every binding: the asset's adaptive (HLS) stream through
// `MediaStreamPlayer`, falling back to its rendered file, with its waveform as
// the controls. Built from the asset URL alone, with no `/info` request first. Framework-free and DOM-free.

import { appendAssetLocation, assetUrlOf } from "../client/CalmLensCdn";
import type { ViewerClaims } from "../client/CalmLensTypes";
import type { AssetView } from "./Asset";
import type { WidgetIcons } from "./Icons";
import { effectiveClaims } from "./Image";
import { type LocaleInput, resolveLocaleMessages } from "./Locale";
import { type CalmLensMessages, resolveMessages } from "./Messages";

/** The options every binding's `CalmLensAudio` reads. */
export interface AudioOptions {
  /** The asset URL: public (`cdn.getAssetUrl`) or signed (`cdn.signAssetUrl`). */
  src: string;
  /**
   * Plays through the waveform: press play, and click, drag or use the arrow keys to seek. Without
   * it, the browser's own controls show. Defaults to `true`.
   */
  waveform?: boolean;
  /**
   * The waveform's peaks, from 0 to 1: `content.rendered.peaks` of `getAssetInfo`. Without them, it
   * reads the asset's info itself once it's on the page.
   */
  peaks?: readonly number[];
  /**
   * Plays the adaptive stream; defaults to `true`. It plays natively where the browser plays HLS
   * (Safari and iOS), and otherwise through hls.js, which loads only then. Audio without a
   * stream, and browsers with neither, play the rendered file.
   */
  stream?: boolean;
  /** Offers the audio's captions, when it has them, through a `<track>`; defaults to `true`. */
  captions?: boolean;
  /** BCP 47 language tag for the captions `<track>` (`srclang`), such as `"en"`. */
  captionsLanguage?: string;
  /** Replaces the component's text, such as the captions track's label (`captions`). */
  messages?: Partial<CalmLensMessages>;
  /** The language of its text: a registered tag, such as `"es"`, or a `CalmLensLocale`. */
  locale?: LocaleInput;
  /** Your own icons for the waveform's button: `play`, `pause`, `muted`, `spinner` and `error`. */
  icons?: WidgetIcons;
  /** The viewer's region and age confirmation, added to every request. */
  viewerClaims?: ViewerClaims;
}

/** The audio `CalmLensAudio` plays, as the view `MediaStreamPlayer.update` reads. */
export type AudioView = Extract<AssetView, { kind: "audio" }>;

export const getAudioView = (options: AudioOptions): AudioView => {
  const base = assetUrlOf(options.src);
  const viewerClaims = effectiveClaims(options.src, options.viewerClaims);
  const hasWaveform = options.waveform !== false;
  return {
    kind: "audio",
    src: appendAssetLocation(base, { viewerClaims }),
    stream:
      options.stream === false
        ? undefined
        : appendAssetLocation(base, { resource: "hls", viewerClaims }),
    waveformUrl: hasWaveform
      ? appendAssetLocation(base, { resource: "preview", viewerClaims })
      : undefined,
    peaks: hasWaveform && options.peaks?.length ? options.peaks : undefined,
    captions:
      options.captions === false
        ? undefined
        : {
            src: appendAssetLocation(base, { resource: "captions", viewerClaims }),
            language: options.captionsLanguage,
            label: resolveMessages(
              resolveLocaleMessages("uploader", options.locale, options.messages),
            ).captions,
          },
  };
};
