// What `CalmLensAudio` plays, in every binding: the asset's adaptive (HLS) stream through
// `MediaStreamPlayer`, falling back to its rendered file, below its waveform.
// Built from the asset URL alone, with no `/info` request first. Framework-free and DOM-free.

import { appendAssetLocation, assetUrlOf } from "../client/CalmLensCdn";
import type { ViewerClaims } from "../client/CalmLensTypes";
import type { AssetView } from "./Asset";
import { effectiveClaims } from "./Image";
import { type CalmLensMessages, resolveMessages } from "./Messages";

/** The options every binding's `CalmLensAudio` reads. */
export interface AudioOptions {
  /** The asset URL: public (`cdn.getAssetUrl`) or signed (`cdn.signAssetUrl`). */
  src: string;
  /** Shows the waveform above the player, which seeks when clicked; defaults to `true`. */
  waveform?: boolean;
  /**
   * The waveform's peaks, from 0 to 1, to colour the part that has played: `content.rendered.peaks`
   * of `getAssetInfo`.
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
            label: resolveMessages(options.messages).captions,
          },
  };
};

/** Moves audio to where its waveform was clicked. */
export const seekToClick = (
  media: HTMLMediaElement | null | undefined,
  event: { currentTarget: EventTarget | null; clientX: number },
): void => {
  if (!media || !Number.isFinite(media.duration) || media.duration <= 0) return;
  const { left, width } = (event.currentTarget as HTMLElement).getBoundingClientRect();
  if (width <= 0) return;
  media.currentTime = Math.min(1, Math.max(0, (event.clientX - left) / width)) * media.duration;
};
