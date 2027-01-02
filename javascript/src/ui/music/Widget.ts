// A small player for a page's music: a button, the song's title and how far it has played. It plays one
// file, so it needs none of the streaming, captions and waveform code of `CalmLensAudio`.

import { MUSIC_ICONS, startOnFirstPress } from "./FirstPress";

export interface MusicPlayerOptions {
  /** The audio file's URL, such as an asset's (`cdn.getAssetUrl`). */
  src: string;
  /** Shown beside the button, and names the player for screen readers. */
  title: string;
  /** Plays again from the start when it ends. */
  loop?: boolean;
  /**
   * Starts when the visitor first presses anything on the page, as browsers allow no sound before.
   * Once it has started, a stop button stays on the screen, and it pauses while the page is hidden.
   */
  startOnFirstPress?: boolean;
}

export interface MusicPlayer {
  /** The `<audio>` it plays in. It downloads nothing until it is played. */
  readonly audio: HTMLAudioElement;
  update(options: MusicPlayerOptions): void;
  destroy(): void;
}

const escapeText = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The player's HTML, for a server to send. `createMusicPlayer` uses it as it is. */
export const renderMusicPlayer = ({ title }: Pick<MusicPlayerOptions, "title">): string => {
  const name = escapeText(title);
  return `<div data-cl-widget="music"><button type="button" data-cl-part="music-button" aria-label="${name}" aria-pressed="false">${MUSIC_ICONS}</button><span data-cl-part="music-track"><span data-cl-part="music-title">${name}</span><input type="range" data-cl-part="music-position" min="0" max="100" step="1" value="0" aria-label="${name}" disabled></span></div>`;
};

/** The players on the page: one plays at a time. */
const playing = new Set<HTMLAudioElement>();

const formatPosition = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/** Shows a music player in `root`, or brings the one a server rendered there to life. */
export const createMusicPlayer = (
  root: HTMLElement,
  initialOptions: MusicPlayerOptions,
): MusicPlayer => {
  let options = initialOptions;
  if (!root.querySelector('[data-cl-widget="music"]')) root.innerHTML = renderMusicPlayer(options);
  const part = <E extends Element>(name: string) =>
    root.querySelector<E>(`[data-cl-part="music-${name}"]`)!;
  const box = root.querySelector('[data-cl-widget="music"]')!;
  const button = part<HTMLButtonElement>("button");
  const position = part<HTMLInputElement>("position");
  const audio = new Audio();
  audio.preload = "none";

  const press = () => {
    if (audio.paused) audio.play()?.catch(() => {});
    else audio.pause();
  };
  const showPlaying = () => button.setAttribute("aria-pressed", String(!audio.paused));
  const showPosition = () => {
    const { duration, currentTime } = audio;
    position.disabled = !(Number.isFinite(duration) && duration > 0);
    if (position.disabled) return;
    position.max = String(Math.round(duration));
    position.value = String(Math.round(currentTime));
    position.style.setProperty("--calmlens-played", `${(currentTime / duration) * 100}%`);
    position.setAttribute("aria-valuetext", formatPosition(currentTime));
  };
  const seek = () => {
    audio.currentTime = Number(position.value);
  };

  button.addEventListener("click", press);
  position.addEventListener("input", seek);
  audio.addEventListener("play", () => {
    for (const other of playing) if (other !== audio) other.pause();
    playing.add(audio);
    showPlaying();
    if ("mediaSession" in navigator && typeof MediaMetadata !== "undefined")
      navigator.mediaSession.metadata = new MediaMetadata({ title: options.title });
  });
  audio.addEventListener("pause", () => {
    playing.delete(audio);
    showPlaying();
  });
  for (const name of ["loadedmetadata", "durationchange", "timeupdate"])
    audio.addEventListener(name, showPosition);

  let stopWaiting: (() => void) | undefined;
  const apply = (previous?: MusicPlayerOptions) => {
    if (previous?.src !== options.src) audio.src = options.src;
    audio.loop = options.loop ?? false;
    if (previous && previous.title !== options.title) {
      part("title").textContent = options.title;
      button.setAttribute("aria-label", options.title);
      position.setAttribute("aria-label", options.title);
    }
    if (
      previous?.startOnFirstPress !== options.startOnFirstPress ||
      previous?.title !== options.title
    ) {
      stopWaiting?.();
      stopWaiting = options.startOnFirstPress
        ? startOnFirstPress(audio, { label: options.title, player: box })
        : undefined;
    }
  };
  apply();

  return {
    audio,
    update: (next) => {
      const previous = options;
      options = next;
      apply(previous);
    },
    destroy: () => {
      stopWaiting?.();
      audio.pause();
      audio.removeAttribute("src");
      button.removeEventListener("click", press);
      position.removeEventListener("input", seek);
      root.replaceChildren();
    },
  };
};
