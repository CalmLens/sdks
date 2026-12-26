// `CalmLensImage`, `CalmLensVideo` and `CalmLensMediaPicker` for Vue. The image and video render
// on the server too; the picker mounts the shared widget from `calmlens/ui` once in the page.

import {
  defineComponent,
  getCurrentInstance,
  h,
  onBeforeUnmount,
  onMounted,
  onUpdated,
  type PropType,
  ref,
  watch,
} from "vue";
import type { CdnTransform, ViewerClaims } from "../client/CalmLensTypes";
import { mergeIcons, type WidgetIcons } from "../ui/Icons";
import {
  getImageView,
  IMAGE_PLACEHOLDER_PROPERTY,
  type ImageOptions,
  placeholderCssValue,
} from "../ui/Image";
import { MediaStreamPlayer } from "../ui/MediaStream";
import type { CalmLensMessages } from "../ui/Messages";
import { hasFailed, PendingImage } from "../ui/PendingImage";
import type { PickedAsset, PickerFetch, PickerPage, PickerTokenSource } from "../ui/picker/Api";
import { createMediaPicker, type MediaPicker, type MediaPickerOptions } from "../ui/picker/Widget";
import { renderPickerPreview } from "../ui/ServerPreview";
import { serverTheme } from "../ui/ServerTheme";
import type { SiteTheme } from "../ui/SiteTheme";
import { getVideoView } from "../ui/Video";
import { hasVueListener, useCalmLensProvided } from "../ui/VueContext";

const optional = <T>(type: PropType<T>) => ({ type, default: undefined });

/**
 * A responsive image for an asset URL: `srcset` at several widths through the CDN's transforms,
 * lazy loading and a blurred placeholder while it loads. Other attributes go to the `<img>`.
 */
export const CalmLensImage = /* @__PURE__ */ defineComponent({
  name: "CalmLensImage",
  props: {
    src: { type: String, required: true as const },
    alt: { type: String, required: true as const },
    widths: /* @__PURE__ */ optional(Array as PropType<number[]>),
    sizes: /* @__PURE__ */ optional(String),
    lens: /* @__PURE__ */ optional(String),
    transform: /* @__PURE__ */ optional([String, Object] as PropType<CdnTransform>),
    width: /* @__PURE__ */ optional(Number),
    height: /* @__PURE__ */ optional(Number),
    eager: { type: Boolean, default: false },
    fetchPriority: /* @__PURE__ */ optional(String as PropType<ImageOptions["fetchPriority"]>),
    placeholder: /* @__PURE__ */ optional(String),
    viewerClaims: /* @__PURE__ */ optional(Object as PropType<ViewerClaims>),
  },
  emits: ["load", "error"],
  setup(props, { emit, expose }) {
    const provided = useCalmLensProvided();
    const image = ref<HTMLImageElement>();
    const pending = new PendingImage();
    const getView = () => {
      const defaults = provided?.value;
      const viewerClaims =
        defaults?.viewerClaims || props.viewerClaims
          ? { ...defaults?.viewerClaims, ...props.viewerClaims }
          : undefined;
      return getImageView({ ...(props as ImageOptions), viewerClaims });
    };
    const markLoaded = () => {
      pending.stop();
      const current = image.value;
      if (!current) return;
      if (current.complete && current.naturalWidth > 0) current.dataset.clLoaded = "";
      else {
        delete current.dataset.clLoaded;
        pending.begin(current, getView());
      }
      // One that failed before hydration fires no `error`.
      if (hasFailed(current)) pending.failed(current, getView());
    };
    onMounted(markLoaded);
    watch(() => getView().src, markLoaded, { flush: "post" });
    onBeforeUnmount(() => pending.stop());
    expose({ element: image });
    return () => {
      const view = getView();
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
          if (pending.waiting) return;
          (event.currentTarget as HTMLImageElement).dataset.clLoaded = "";
          emit("load", event);
        },
        onError: (event: Event) => {
          if (pending.waiting) return;
          pending.failed(event.currentTarget as HTMLImageElement, view);
          emit("error", event);
        },
      });
    };
  },
});

/**
 * Plays a video asset: its adaptive (HLS) stream where there is one, otherwise its rendered file,
 * with its preview still as the poster. Other attributes go to the `<video>`.
 */
export const CalmLensVideo = /* @__PURE__ */ defineComponent({
  name: "CalmLensVideo",
  props: {
    src: { type: String, required: true as const },
    poster: /* @__PURE__ */ optional([String, Boolean] as PropType<string | false>),
    stream: { type: Boolean, default: true },
    lens: /* @__PURE__ */ optional(String),
    captions: { type: Boolean, default: true },
    captionsLanguage: /* @__PURE__ */ optional(String),
    messages: /* @__PURE__ */ optional(Object as PropType<Partial<CalmLensMessages>>),
    viewerClaims: /* @__PURE__ */ optional(Object as PropType<ViewerClaims>),
    controls: { type: Boolean, default: true },
  },
  emits: ["error"],
  setup(props, { emit, slots, expose }) {
    const provided = useCalmLensProvided();
    const video = ref<HTMLVideoElement>();
    const streams = new MediaStreamPlayer(() => false);
    const view = () => {
      const defaults = provided?.value;
      return getVideoView({
        ...props,
        viewerClaims:
          defaults?.viewerClaims || props.viewerClaims
            ? { ...defaults?.viewerClaims, ...props.viewerClaims }
            : undefined,
        messages:
          defaults?.messages || props.messages
            ? { ...defaults?.messages, ...props.messages }
            : undefined,
      });
    };
    const sync = () => streams.update(video.value, view());
    onMounted(sync);
    onUpdated(sync);
    onBeforeUnmount(() => streams.stop());
    expose({
      element: video,
      play: () => video.value?.play(),
      pause: () => video.value?.pause(),
    });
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
              srclang: current.captions.language,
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
 * client token from your server: `token`, `getToken` or `tokenUrl`. Listening to `cancel` shows
 * the cancel button.
 */
export const CalmLensMediaPicker = /* @__PURE__ */ defineComponent({
  name: "CalmLensMediaPicker",
  props: {
    projectId: { type: String, required: true as const },
    initialPage: /* @__PURE__ */ optional(Object as PropType<PickerPage>),
    token: /* @__PURE__ */ optional(String),
    getToken: /* @__PURE__ */ optional(Function as PropType<PickerTokenSource>),
    tokenUrl: /* @__PURE__ */ optional(String),
    multiple: { type: Boolean, default: false },
    maxSelected: /* @__PURE__ */ optional(Number),
    accept: /* @__PURE__ */ optional(String),
    folderId: /* @__PURE__ */ optional(String),
    baseUrl: /* @__PURE__ */ optional(String),
    icons: /* @__PURE__ */ optional(Object as PropType<WidgetIcons>),
    messages: /* @__PURE__ */ optional(Object as PropType<Partial<CalmLensMessages>>),
    theme: /* @__PURE__ */ optional(Object as PropType<SiteTheme | null>),
    fetch: /* @__PURE__ */ optional(Function as PropType<PickerFetch>),
  },
  emits: {
    select: (_assets: PickedAsset[]) => true,
    "selection-change": (_assets: PickedAsset[]) => true,
    cancel: () => true,
  },
  setup(props, { emit, expose }) {
    const provided = useCalmLensProvided();
    const instance = getCurrentInstance();
    const root = ref<HTMLElement>();
    let picker: MediaPicker | undefined;
    const options = (): MediaPickerOptions => {
      const defaults = provided?.value;
      return {
        ...props,
        baseUrl: props.baseUrl ?? defaults?.baseUrl,
        theme: props.theme !== undefined ? props.theme : defaults?.theme,
        icons: mergeIcons(defaults?.icons, props.icons),
        onSelect: (assets) => emit("select", assets),
        onSelectionChange: (assets) => emit("selection-change", assets),
        onCancel: hasVueListener(instance?.vnode.props, "onCancel")
          ? () => emit("cancel")
          : undefined,
      };
    };
    onMounted(() => {
      picker = createMediaPicker(root.value!, options());
    });
    watch(
      () => [props, provided?.value] as const,
      () => picker?.update(options()),
      { deep: true },
    );
    onBeforeUnmount(() => {
      picker?.destroy();
      picker = undefined;
    });
    expose({
      element: root,
      get selected() {
        return picker?.selected ?? [];
      },
      clearSelection: () => picker?.clearSelection(),
    });
    const first = options();
    const innerHTML = renderPickerPreview(first);
    const theme = serverTheme(first);
    return () => h("div", { ref: root, "data-cl-widget": "picker", ...theme, innerHTML });
  },
});
