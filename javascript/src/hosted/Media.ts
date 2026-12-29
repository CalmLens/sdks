import { renderAudioPreview, renderVideoPreview } from "../ElementPreviews";
import { CalmLensAudioElement, CalmLensVideoElement } from "../media/Elements";
import type { AudioOptions } from "../ui/Audio";
import {
  getImageView,
  IMAGE_PLACEHOLDER_PROPERTY,
  type ImageOptions,
  placeholderCssValue,
} from "../ui/Image";
import { type MountImageOptions, mountImage } from "../ui/ImageWidget";
import type { VideoOptions } from "../ui/Video";
import { type HostedWidget, hostElement, takeDefaults } from "./Hosted";

interface PlayerOptions {
  /** The player's controls. Defaults to `true`. */
  controls?: boolean;
  /** Plays once it can. Browsers only allow it with `muted`. */
  autoPlay?: boolean;
  muted?: boolean;
  loop?: boolean;
  /** Names the player for screen readers. */
  label?: string;
  onLoad?: () => void;
  onError?: () => void;
  onPlay?: () => void;
  onEnded?: () => void;
  /** It played on, with its position in seconds. */
  onTimeUpdate?: (currentTime: number) => void;
}
export interface VideoHostOptions extends VideoOptions, Omit<PlayerOptions, "controls"> {
  /** The browser's controls (`true`, the default), none (`false`) or CalmLens's (`"custom"`). */
  controls?: boolean | "custom";
  width?: number;
  height?: number;
}
export interface AudioHostOptions extends AudioOptions, PlayerOptions {}
export interface PlayerHandle {
  play(): Promise<void> | undefined;
  pause(): void;
}
export type ImageHostOptions = MountImageOptions;

const IMAGE_OPTION_NAMES = [
  "src",
  "alt",
  "widths",
  "sizes",
  "lens",
  "transform",
  "width",
  "height",
  "eager",
  "fetchPriority",
  "placeholder",
  "viewerClaims",
  "onLoad",
  "onError",
] as const satisfies readonly (keyof MountImageOptions)[];

export const hostedImage: HostedWidget<ImageHostOptions, object> = {
  name: "image",
  tag: "img",
  optionNames: IMAGE_OPTION_NAMES,
  methods: [],
  withDefaults: /* @__PURE__ */ takeDefaults("viewerClaims"),
  server: (options: ImageOptions) => {
    const view = getImageView(options);
    return {
      attributes: {
        "data-cl-widget": "image",
        // `loading` and `sizes` go before `srcset` and `src`, so a lazy image isn't fetched eagerly.
        loading: view.loading,
        decoding: view.decoding,
        fetchpriority: view.fetchPriority,
        width: view.width,
        height: view.height,
        alt: options.alt,
        sizes: view.sizes,
        srcset: view.srcSet,
        src: view.src,
        style:
          view.placeholderUrl &&
          `${IMAGE_PLACEHOLDER_PROPERTY}:${placeholderCssValue(view.placeholderUrl)}`,
      },
      html: "",
    };
  },
  mount: (root, options) => mountImage(root as HTMLImageElement, options),
};

const PLAYER_PROPERTIES = [
  "src",
  "stream",
  "captions",
  "captionsLanguage",
  "controls",
  "autoPlay",
  "muted",
  "loop",
  "label",
  "viewerClaims",
  "messages",
  "locale",
] as const satisfies readonly (keyof VideoHostOptions & keyof AudioHostOptions)[];
const VIDEO_PROPERTIES = [
  ...PLAYER_PROPERTIES,
  "poster",
  "lens",
  "width",
  "height",
  "thumbnails",
  "keyboardShortcuts",
  "icons",
  "classNames",
] as const satisfies readonly (keyof VideoHostOptions)[];
const AUDIO_PROPERTIES = [
  ...PLAYER_PROPERTIES,
  "waveform",
  "peaks",
  "icons",
] as const satisfies readonly (keyof AudioHostOptions)[];

const EVENTS = {
  onLoad: "calmlens-load",
  onError: "calmlens-error",
  onPlay: "calmlens-play",
  onEnded: "calmlens-ended",
  onTimeUpdate: "calmlens-timeupdate",
};
const DEFAULTS = { controls: true, stream: true, captions: true };
const METHODS = {
  play: (root: HTMLElement) => (root as CalmLensVideoElement).play(),
  pause: (root: HTMLElement) => (root as CalmLensVideoElement).pause(),
};

export const hostedVideo: HostedWidget<VideoHostOptions, PlayerHandle> =
  /* @__PURE__ */ hostElement<VideoHostOptions, PlayerHandle>({
    name: "video",
    element: () => CalmLensVideoElement,
    optionNames: VIDEO_PROPERTIES,
    properties: [...VIDEO_PROPERTIES, "controlsMode"],
    defaults: { ...DEFAULTS, keyboardShortcuts: true },
    // The element takes whose controls they are apart from whether there are any
    toProperties: ({ controls, ...options }) => ({
      ...options,
      controls: controls === "custom" ? true : controls,
      controlsMode: controls === "custom" ? "custom" : undefined,
    }),
    events: EVENTS,
    methods: METHODS,
    withDefaults: /* @__PURE__ */ takeDefaults("viewerClaims", "messages"),
    preview: renderVideoPreview,
  });

export const hostedAudio: HostedWidget<AudioHostOptions, PlayerHandle> =
  /* @__PURE__ */ hostElement<AudioHostOptions, PlayerHandle>({
    name: "audio",
    element: () => CalmLensAudioElement,
    optionNames: AUDIO_PROPERTIES,
    properties: AUDIO_PROPERTIES,
    defaults: { ...DEFAULTS, waveform: true },
    events: EVENTS,
    methods: METHODS,
    withDefaults: /* @__PURE__ */ takeDefaults("viewerClaims", "messages"),
    preview: renderAudioPreview,
  });
