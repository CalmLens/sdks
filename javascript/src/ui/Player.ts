// The video and audio players of the web components, and their HTML on a server: `<calmlens-video>`,
// `<calmlens-audio>` and `<calmlens-asset>` all show these.
import type { AudioView } from "./Audio";
import type { Draw } from "./Dom";
import type { MediaStreamPlayer } from "./MediaStream";
import type { VideoView } from "./Video";

export interface PlayerContentOptions {
  /** Names the player for screen readers. */
  label?: string;
  /** The captions track's label, for a view without one. */
  captionsLabel?: string;
  /** Controls mode: `true`/`"native"` uses browser controls, `"custom"` uses CalmLens chrome, `false` hides both. */
  controls?: boolean | "native" | "custom";
  autoPlay?: boolean;
  muted?: boolean;
  loop?: boolean;
}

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
      controls: controls === true || controls === "native" || undefined,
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
