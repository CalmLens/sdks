// The video and audio players of the web components, and their HTML on a server: `<calmlens-video>`,
// `<calmlens-audio>` and `<calmlens-asset>` all show these.
import { getPeakHeights, getPlayedPercent } from "./Asset";
import { type AudioView, seekToClick } from "./Audio";
import type { Draw } from "./Dom";
import type { MediaStreamPlayer } from "./MediaStream";
import type { VideoView } from "./Video";

export interface PlayerContentOptions {
  /** Names the player for screen readers. */
  label?: string;
  /** The captions track's label, for a view without one. */
  captionsLabel?: string;
  controls?: boolean;
  autoPlay?: boolean;
  muted?: boolean;
  loop?: boolean;
}

/** Audio's progress drawn over its waveform; decorative, as the audio's own controls report it. */
const drawProgress = ({ el }: Draw, peaks: readonly number[]) => {
  const bars = (played: boolean) =>
    el(
      "div",
      { "data-cl-part": "asset-peaks", "data-cl-played": played },
      getPeakHeights(peaks).map((height) => el("span", { style: `height: ${height}%` })),
    );
  return el(
    "div",
    {
      "data-cl-part": "asset-progress",
      "aria-hidden": "true",
      style: "--calmlens-played: 0%",
    },
    [bars(false), bars(true)],
  );
};

/** Audio's waveform: the preview still, with the played part of its peaks drawn over it. */
export const drawWaveform = (draw: Draw, { waveformUrl, peaks }: AudioView) =>
  waveformUrl || peaks
    ? draw.el("div", { "data-cl-part": "asset-waveform" }, [
        waveformUrl &&
          draw.el("img", {
            "data-cl-part": "asset-wave",
            src: waveformUrl,
            alt: "",
            "aria-hidden": "true",
          }),
        peaks && drawProgress(draw, peaks),
      ])
    : undefined;

/** The `<video>` or `<audio>`, with any attributes of its own. */
export const drawPlayer = (
  { el }: Draw,
  view: VideoView | AudioView,
  { label, captionsLabel, controls, autoPlay, muted, loop }: PlayerContentOptions,
  attributes: Record<string, string | number | undefined> = {},
) =>
  el(
    view.kind,
    {
      ...attributes,
      // A stream sets the element's source itself.
      src: view.stream ? undefined : view.src,
      poster: view.kind === "video" ? view.poster : undefined,
      controls,
      autoplay: autoPlay,
      muted,
      loop,
      playsinline: view.kind === "video",
      preload: "metadata",
      // The captions come from the CDN, another origin: a track loads only through CORS.
      crossorigin: view.captions ? "anonymous" : undefined,
      "aria-label": label || undefined,
    },
    [
      view.captions &&
        el("track", {
          kind: "captions",
          src: view.captions.src,
          srclang: view.captions.language,
          label: view.captions.label ?? captionsLabel,
          default: true,
        }),
    ],
  );

export interface PlayerEvents {
  onLoad(): void;
  /** The file itself failed: a stream that fails is replaced by the file. */
  onError(): void;
  onPlay(): void;
  onEnded(): void;
  onTimeUpdate(): void;
}

/** Reports what a player on the page does. */
export const listenToPlayer = (
  media: HTMLMediaElement,
  streams: MediaStreamPlayer,
  { onLoad, onError, onPlay, onEnded, onTimeUpdate }: PlayerEvents,
): void => {
  media.addEventListener("loadedmetadata", onLoad);
  media.addEventListener("error", () => {
    if (!streams.recover(media)) onError();
  });
  media.addEventListener("play", onPlay);
  media.addEventListener("ended", onEnded);
  media.addEventListener("timeupdate", onTimeUpdate);
};

/** Makes a waveform on the page follow its audio, and seek it when clicked. */
export const connectWaveform = (waveform: HTMLElement, media: HTMLMediaElement): void => {
  const progress = waveform.querySelector<HTMLElement>('[data-cl-part="asset-progress"]');
  const image = waveform.querySelector<HTMLImageElement>('[data-cl-part="asset-wave"]');
  media.addEventListener("timeupdate", () =>
    progress?.style.setProperty("--calmlens-played", `${getPlayedPercent(media)}%`),
  );
  waveform.addEventListener("click", (event) => seekToClick(media, event));
  image?.addEventListener("error", () => {
    if (progress) image.remove();
    else waveform.hidden = true;
  });
};
