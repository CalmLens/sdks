// `CalmLensImage`, `CalmLensVideo` and `CalmLensMediaPicker` for Vue. The image and video render
// on the server too; the picker mounts the shared widget from `calmlens/ui` once in the page.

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
import type { CdnTransform, ViewerClaims } from "../client/CalmLensTypes";
import type { WidgetIcons } from "../ui/Icons";
import {
  getImageView,
  IMAGE_PLACEHOLDER_PROPERTY,
  type ImageOptions,
  placeholderCssValue,
} from "../ui/Image";
import { MediaStreamPlayer } from "../ui/MediaStream";
import type { CalmLensMessages } from "../ui/Messages";
import type { PickedAsset, PickerFetch, PickerPage, PickerTokenSource } from "../ui/picker/Api";
import { createMediaPicker, type MediaPicker, type MediaPickerOptions } from "../ui/picker/Widget";
import { renderPickerPreview } from "../ui/ServerPreview";
import type { SiteTheme } from "../ui/SiteTheme";
import { getVideoView } from "../ui/Video";

const optional = <T>(type: PropType<T>) => ({ type, default: undefined });

/**
 * A responsive image for an asset URL: `srcset` at several widths through the CDN's transforms,
 * lazy loading and a blurred placeholder while it loads. Other attributes go to the `<img>`.
 */
export const CalmLensImage = defineComponent({
  name: "CalmLensImage",
  props: {
    src: { type: String, required: true as const },
    alt: { type: String, required: true as const },
    widths: optional(Array as PropType<number[]>),
    sizes: optional(String),
    lens: optional(String),
    transform: optional([String, Object] as PropType<CdnTransform>),
    width: optional(Number),
    height: optional(Number),
    eager: { type: Boolean, default: false },
    fetchPriority: optional(String as PropType<ImageOptions["fetchPriority"]>),
    placeholder: optional(String),
    viewerClaims: optional(Object as PropType<ViewerClaims>),
  },
  emits: ["load", "error"],
  setup(props, { emit }) {
    const image = ref<HTMLImageElement>();
    const markLoaded = () => {
      const current = image.value;
      if (current?.complete && current.naturalWidth > 0) current.dataset.clLoaded = "";
    };
    onMounted(markLoaded);
    return () => {
      const view = getImageView(props as ImageOptions);
      return h("img", {
        ref: image,
        "data-cl-widget": "image",
        loading: view.loading,
        decoding: view.decoding,
        fetchpriority: view.fetchPriority,
        sizes: view.sizes,
        srcset: view.srcSet,
        src: view.src,
        alt: props.alt,
        width: view.width,
        height: view.height,
        style: view.placeholderUrl
          ? { [IMAGE_PLACEHOLDER_PROPERTY]: placeholderCssValue(view.placeholderUrl) }
          : undefined,
        onLoad: (event: Event) => {
          (event.currentTarget as HTMLImageElement).dataset.clLoaded = "";
          emit("load", event);
        },
        onError: (event: Event) => emit("error", event),
      });
    };
  },
});

/**
 * Plays a video asset: its adaptive (HLS) stream where there is one, otherwise its rendered file,
 * with its preview still as the poster. Other attributes go to the `<video>`.
 */
export const CalmLensVideo = defineComponent({
  name: "CalmLensVideo",
  props: {
    src: { type: String, required: true as const },
    poster: optional([String, Boolean] as PropType<string | false>),
    stream: { type: Boolean, default: true },
    lens: optional(String),
    captions: { type: Boolean, default: true },
    messages: optional(Object as PropType<Partial<CalmLensMessages>>),
    viewerClaims: optional(Object as PropType<ViewerClaims>),
    controls: { type: Boolean, default: true },
  },
  emits: ["error"],
  setup(props, { emit, slots }) {
    const video = ref<HTMLVideoElement>();
    const streams = new MediaStreamPlayer(() => false);
    const view = () => getVideoView(props);
    const sync = () => streams.update(video.value, view());
    onMounted(sync);
    onUpdated(sync);
    onBeforeUnmount(() => streams.stop());
    return () => {
      const current = view();
      return h(
        "video",
        {
          ref: video,
          "data-cl-widget": "video",
          playsinline: true,
          preload: "metadata",
          controls: props.controls,
          src: current.stream ? undefined : current.src,
          poster: current.poster,
          // The captions come from the CDN, another origin: a track loads only through CORS.
          crossorigin: current.captions ? "anonymous" : undefined,
          onError: (event: Event) => {
            if (!streams.recover(event.currentTarget as HTMLVideoElement)) emit("error", event);
          },
        },
        [
          slots.default?.(),
          current.captions &&
            h("track", {
              kind: "captions",
              src: current.captions.src,
              label: current.captions.label,
              default: true,
            }),
        ],
      );
    };
  },
});

/**
 * Lists a project's folders and assets for your users to choose one or several, with search. Emits
 * `select` with the chosen assets' IDs and URLs, `cancel` and `selection-change`. It needs a
 * picker token from your server: `token`, `getToken` or `tokenUrl`. Listening to `cancel` shows
 * the cancel button.
 */
export const CalmLensMediaPicker = defineComponent({
  name: "CalmLensMediaPicker",
  props: {
    project: { type: String, required: true as const },
    initialPage: optional(Object as PropType<PickerPage>),
    token: optional(String),
    getToken: optional(Function as PropType<PickerTokenSource>),
    tokenUrl: optional(String),
    multiple: { type: Boolean, default: false },
    maxSelected: optional(Number),
    accept: optional(String),
    folder: optional(String),
    baseUrl: optional(String),
    icons: optional(Object as PropType<WidgetIcons>),
    messages: optional(Object as PropType<Partial<CalmLensMessages>>),
    theme: optional(Object as PropType<SiteTheme | null>),
    fetch: optional(Function as PropType<PickerFetch>),
    onCancel: optional(Function as PropType<() => void>),
  },
  emits: {
    select: (_assets: PickedAsset[]) => true,
    "selection-change": (_assets: PickedAsset[]) => true,
  },
  setup(props, { emit }) {
    const root = ref<HTMLElement>();
    let picker: MediaPicker | undefined;
    const options = (): MediaPickerOptions => ({
      ...props,
      onSelect: (assets) => emit("select", assets),
      onSelectionChange: (assets) => emit("selection-change", assets),
    });
    onMounted(() => {
      picker = createMediaPicker(root.value!, options());
    });
    watch(
      () => ({ ...props }),
      () => picker?.update(options()),
    );
    onBeforeUnmount(() => {
      picker?.destroy();
      picker = undefined;
    });
    const innerHTML = renderPickerPreview(props);
    return () => h("div", { ref: root, "data-cl-widget": "picker", innerHTML });
  },
});
