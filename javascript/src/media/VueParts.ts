// The elements that show an asset's image, video and audio in Vue. `CalmLensImage`,
// `CalmLensVideo`, `CalmLensAudio` and `CalmLensAsset` all render these.

import {
  defineComponent,
  h,
  onBeforeUnmount,
  onMounted,
  onUpdated,
  type PropType,
  ref,
  watch,
} from "vue";
import { getPeakHeights } from "../ui/Asset";
import { type AudioView, seekToClick } from "../ui/Audio";
import type { ImageView } from "../ui/Image";
import { MediaStreamPlayer } from "../ui/MediaStream";
import { adoptFailure, hasFailed, PendingImage } from "../ui/PendingImage";
import type { VideoView } from "../ui/Video";

/** What a `ref` to `ImageElement` or `PlayerElement` gives. */
export interface Exposed<E extends HTMLElement> {
  element?: E;
}

/** What a `ref` to `Waveform` gives. */
export interface ExposedWaveform {
  setPlayed(percent: number): void;
}

/** The `<img>`. Its `load` and `error` are never those of what shows while it waits. */
export const ImageElement = /* @__PURE__ */ defineComponent({
  name: "CalmLensImageElement",
  props: {
    view: { type: Object as PropType<ImageView>, required: true as const },
    /** Whether it waits for an image that CalmLens can't serve yet. */
    waits: { type: Boolean, default: true },
  },
  // `refused`: it stopped waiting, as the image was refused.
  emits: ["load", "error", "refused"],
  setup(props, { emit, expose }) {
    const image = ref<HTMLImageElement>();
    const pending = new PendingImage(() => emit("refused"));
    const markLoaded = () => {
      pending.stop();
      const current = image.value;
      if (!current) return;
      if (current.complete && current.naturalWidth > 0) current.dataset.clLoaded = "";
      else {
        delete current.dataset.clLoaded;
        if (props.waits) pending.begin(current, props.view);
      }
      // One that failed before hydration fires no `error`.
      if (props.waits && hasFailed(current)) pending.failed(current, props.view);
    };
    onMounted(markLoaded);
    watch(() => [props.view.src, props.waits], markLoaded, { flush: "post" });
    onBeforeUnmount(() => pending.stop());
    expose({ element: image });
    return () => {
      const { view } = props;
      return h("img", {
        ref: image,
        loading: view.loading,
        decoding: view.decoding,
        fetchpriority: view.fetchPriority,
        sizes: view.sizes,
        srcset: view.srcSet,
        src: view.src,
        width: view.width,
        height: view.height,
        onLoad: (event: Event) => {
          if (pending.waiting) return;
          (event.currentTarget as HTMLImageElement).dataset.clLoaded = "";
          emit("load", event);
        },
        onError: (event: Event) => {
          if (pending.waiting) return;
          if (props.waits) pending.failed(event.currentTarget as HTMLImageElement, view);
          emit("error", event);
        },
      });
    };
  },
});

/** The `<video>` or `<audio>`. Its `error` is never that of a stream the file then replaces. */
export const PlayerElement = /* @__PURE__ */ defineComponent({
  name: "CalmLensPlayerElement",
  props: {
    view: { type: Object as PropType<VideoView | AudioView>, required: true as const },
    /** The captions track's label, for a view without one. */
    captionsLabel: { type: String, default: undefined },
    /** The stream was refused; returns `true` if a fresh URL is on its way. */
    recoverStream: {
      type: Function as PropType<(media: HTMLMediaElement) => boolean>,
      default: undefined,
    },
  },
  emits: ["error"],
  setup(props, { emit, slots, expose }) {
    const media = ref<HTMLMediaElement>();
    const streams = new MediaStreamPlayer((element) => props.recoverStream?.(element) ?? false);
    // A stream plays through the element, so it starts after the render.
    const sync = () => streams.update(media.value, props.view);
    onMounted(sync);
    onUpdated(sync);
    onBeforeUnmount(() => streams.stop());
    expose({ element: media });
    return () => {
      const { view } = props;
      const { captions } = view;
      return h(
        view.kind,
        {
          ref: media,
          playsinline: view.kind === "video" ? true : undefined,
          preload: "metadata",
          // A stream sets the element's source itself.
          ...(view.stream ? {} : { src: view.src }),
          poster: view.kind === "video" ? view.poster : undefined,
          // The captions come from the CDN, another origin: a track loads only through CORS.
          crossorigin: captions ? "anonymous" : undefined,
          onError: (event: Event) => {
            if (!streams.recover(event.currentTarget as HTMLMediaElement)) emit("error", event);
          },
        },
        [
          slots.default?.(),
          captions &&
            h("track", {
              kind: "captions",
              src: captions.src,
              srclang: captions.language,
              label: captions.label ?? props.captionsLabel,
              default: true,
            }),
        ],
      );
    };
  },
});

/** Audio's waveform: the preview still, with the played part of its peaks drawn over it. */
export const Waveform = /* @__PURE__ */ defineComponent({
  name: "CalmLensWaveform",
  props: {
    view: { type: Object as PropType<AudioView>, required: true as const },
    media: { type: Object as PropType<HTMLMediaElement>, default: undefined },
  },
  setup(props, { expose }) {
    const image = ref<HTMLImageElement>();
    const progress = ref<HTMLElement>();
    const failedUrl = ref<string>();
    onMounted(() => {
      const url = props.view.waveformUrl;
      adoptFailure(image.value, () => {
        failedUrl.value = url;
      });
    });
    expose({
      setPlayed: (percent: number) =>
        progress.value?.style.setProperty("--calmlens-played", `${percent}%`),
    });
    return () => {
      const { peaks, waveformUrl } = props.view;
      const url = waveformUrl === failedUrl.value ? undefined : waveformUrl;
      if (!url && !peaks) return undefined;
      const bars = () =>
        getPeakHeights(peaks ?? []).map((height) => h("span", { style: { height: `${height}%` } }));
      return h(
        "div",
        {
          "data-cl-part": "asset-waveform",
          onClick: (event: MouseEvent) => seekToClick(props.media, event),
        },
        [
          url &&
            h("img", {
              ref: image,
              "data-cl-part": "asset-wave",
              src: url,
              alt: "",
              "aria-hidden": "true",
              onError: () => {
                failedUrl.value = url;
              },
            }),
          // Decorative: the audio element's own controls report its progress.
          peaks &&
            h(
              "div",
              {
                ref: progress,
                "data-cl-part": "asset-progress",
                "aria-hidden": "true",
                style: { "--calmlens-played": "0%" },
              },
              [
                h("div", { "data-cl-part": "asset-peaks" }, bars()),
                h("div", { "data-cl-part": "asset-peaks", "data-cl-played": "" }, bars()),
              ],
            ),
        ],
      );
    };
  },
});
