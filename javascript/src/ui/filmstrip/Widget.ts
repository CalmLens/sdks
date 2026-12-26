// A video's frames along its length, which are also its controls. Every binding mounts this one.

import { type Child, type Draw, pageDraw } from "../Dom";
import {
  TIMELINE_OPTION_NAMES,
  Timeline,
  type TimelineOptions,
  type TimelineWidget,
  timelinePreview,
} from "../timeline/Timeline";

export interface FilmstripOptions extends TimelineOptions {
  /**
   * The video file to take the frames from. Defaults to the one `media` plays, if it plays a file
   * rather than a stream.
   */
  src?: string;
}

export const FILMSTRIP_OPTION_NAMES = [
  ...TIMELINE_OPTION_NAMES,
  "src",
] as const satisfies readonly (keyof FilmstripOptions)[];

export type FilmstripWidget = TimelineWidget<FilmstripOptions>;

const MIN_FRAMES = 4;
const MAX_FRAMES = 16;

const strip = (draw: Draw): Child[] => [
  draw.el("div", {
    "data-cl-part": "filmstrip-frames",
    "data-cl-art": true,
    "aria-hidden": "true",
  }),
];

const preview = /* @__PURE__ */ timelinePreview<FilmstripOptions>("filmstrip", strip);

/** The filmstrip as it first shows, for a server to send: its frames come from the browser. */
export const renderFilmstripPreview = (options: FilmstripOptions): string => preview.html(options);
/** The attributes on the filmstrip's own element, for a server to send. */
export const filmstripServerRoot = (options: FilmstripOptions) => preview.root(options);

class Filmstrip extends Timeline<FilmstripOptions> {
  #src: string | undefined;
  #frames: HTMLCanvasElement[] = [];
  #stop: (() => void) | undefined;
  #following: AbortController | undefined;
  #followed: HTMLMediaElement | undefined;

  override destroy(): void {
    this.#stop?.();
    this.#following?.abort();
    super.destroy();
  }

  protected override art(): Child[] {
    return strip(pageDraw);
  }

  protected override artKey(): unknown {
    return "";
  }

  protected override drawn(track: HTMLElement): void {
    track.querySelector('[data-cl-part="filmstrip-frames"]')?.replaceChildren(...this.#frames);
  }

  protected override load(): void {
    const { media } = this;
    if (media !== this.#followed) {
      this.#following?.abort();
      this.#followed = media;
      if (media) {
        this.#following = new AbortController();
        media.addEventListener("loadedmetadata", () => this.load(), {
          signal: this.#following.signal,
        });
      }
    }
    const played = media?.currentSrc;
    // A stream's source is made in the page, and can't be opened a second time.
    const src = this.options.src ?? (played && !this.#isStream(played) ? played : undefined);
    if (src === this.#src) return;
    this.#stop?.();
    this.#stop = undefined;
    this.#src = src;
    this.#frames = [];
    if (src) this.#read(src);
  }

  #isStream(src: string): boolean {
    return src.startsWith("blob:") || /\/hls(?:[/?#]|$)|\.m3u8(?:[?#]|$)/.test(src);
  }

  /** Draws the frames one at a time, from a second copy of the video that never plays. */
  #read(src: string): void {
    const video = this.root.ownerDocument.createElement("video");
    const reading = new AbortController();
    const { signal } = reading;
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    this.#stop = () => {
      reading.abort();
      video.removeAttribute("src");
      video.load();
    };
    let next = 0;
    const seek = () => {
      const { duration } = video;
      video.currentTime = Math.min(
        Math.max(0, duration - 0.05),
        ((next + 0.5) / this.#frames.length) * duration,
      );
    };
    video.addEventListener(
      "loadeddata",
      () => {
        const { videoWidth: width, videoHeight: height, duration } = video;
        const box = this.root.querySelector('[data-cl-part="filmstrip-frames"]');
        if (!width || !height || !Number.isFinite(duration) || !box) return;
        const { width: boxWidth, height: boxHeight } = box.getBoundingClientRect();
        const fits = Math.round(boxWidth / ((boxHeight || 1) * (width / height)));
        const count = Math.min(MAX_FRAMES, Math.max(MIN_FRAMES, fits || 0));
        // Twice the strip's height, for sharp screens.
        const scale = Math.min(1, (2 * (boxHeight || 64)) / height);
        this.#frames = Array.from({ length: count }, () => {
          const canvas = pageDraw.el("canvas", { "data-cl-part": "filmstrip-frame" });
          canvas.width = Math.round(width * scale);
          canvas.height = Math.round(height * scale);
          return canvas;
        });
        box.replaceChildren(...this.#frames);
        seek();
      },
      { signal, once: true },
    );
    video.addEventListener(
      "seeked",
      () => {
        const canvas = this.#frames[next];
        if (!canvas) return;
        canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.setAttribute("data-cl-drawn", "");
        next += 1;
        if (next < this.#frames.length) seek();
        else this.#stop?.();
      },
      { signal },
    );
    video.src = src;
  }
}

/** Makes an element a video's frames and its controls. */
export const createFilmstrip = (root: HTMLElement, options: FilmstripOptions): FilmstripWidget =>
  new Filmstrip(root, "filmstrip", options).mount();
