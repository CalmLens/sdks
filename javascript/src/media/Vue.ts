// `CalmLensImage`, `CalmLensVideo`, `CalmLensAudio` and `CalmLensMediaPicker` for Vue. The first
// three render on the server too; the picker mounts the shared widget from `calmlens/ui` once in the page.

import {
  computed,
  defineComponent,
  getCurrentInstance,
  h,
  onBeforeUnmount,
  onMounted,
  type PropType,
  ref,
  watch,
} from "vue";
import type { CdnTransform, ViewerClaims } from "../client/CalmLensTypes";
import { getAudioView } from "../ui/Audio";
import { mergeIcons, type WidgetIcons } from "../ui/Icons";
import {
  getImageView,
  IMAGE_PLACEHOLDER_PROPERTY,
  type ImageOptions,
  placeholderCssValue,
} from "../ui/Image";
import type { CalmLensMessages } from "../ui/Messages";
import type { PickedAsset, PickerFetch, PickerPage, PickerTokenSource } from "../ui/picker/Api";
import { createMediaPicker, type MediaPicker, type MediaPickerOptions } from "../ui/picker/Widget";
import { renderPickerPreview } from "../ui/ServerPreview";
import { serverTheme } from "../ui/ServerTheme";
import type { SiteTheme } from "../ui/SiteTheme";
import { toTrustedHtml } from "../ui/TrustedHtml";
import { getVideoView } from "../ui/Video";
import { hasVueListener, useCalmLensProvided } from "../ui/VueContext";
import { CalmLensWaveform } from "../waveform/Vue";
import { type Exposed, ImageElement, PlayerElement } from "./VueParts";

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
    const image = ref<Exposed<HTMLImageElement>>();
    const getView = () => {
      const defaults = provided?.value;
      const viewerClaims =
        defaults?.viewerClaims || props.viewerClaims
          ? { ...defaults?.viewerClaims, ...props.viewerClaims }
          : undefined;
      return getImageView({ ...(props as ImageOptions), viewerClaims });
    };
    expose({ element: computed(() => image.value?.element) });
    return () => {
      const view = getView();
      return h(ImageElement, {
        ref: image,
        view,
        "data-cl-widget": "image",
        alt: props.alt,
        style: view.placeholderUrl
          ? { [IMAGE_PLACEHOLDER_PROPERTY]: placeholderCssValue(view.placeholderUrl) }
          : undefined,
        onLoad: (event: Event) => emit("load", event),
        onError: (event: Event) => emit("error", event),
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
    const player = ref<Exposed<HTMLMediaElement>>();
    const video = computed(() => player.value?.element as HTMLVideoElement | undefined);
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
    expose({
      element: video,
      play: () => video.value?.play(),
      pause: () => video.value?.pause(),
    });
    return () =>
      h(
        PlayerElement,
        {
          ref: player,
          view: view(),
          "data-cl-widget": "video",
          controls: props.controls,
          onError: (event: Event) => emit("error", event),
        },
        slots.default && { default: slots.default },
      );
  },
});

/**
 * Plays an audio asset: its adaptive (HLS) stream where there is one, otherwise its rendered file,
 * with its waveform as its controls. `:controls="false"` shows the waveform without the play button
 * and times, and `:waveform="false"` the browser's own controls. `class` and `style` go to the element around both, and other attributes to
 * the `<audio>`.
 */
export const CalmLensAudio = /* @__PURE__ */ defineComponent({
  name: "CalmLensAudio",
  inheritAttrs: false,
  props: {
    src: { type: String, required: true as const },
    waveform: { type: Boolean, default: true },
    peaks: /* @__PURE__ */ optional(Array as PropType<readonly number[]>),
    stream: { type: Boolean, default: true },
    captions: { type: Boolean, default: true },
    captionsLanguage: /* @__PURE__ */ optional(String),
    messages: /* @__PURE__ */ optional(Object as PropType<Partial<CalmLensMessages>>),
    icons: /* @__PURE__ */ optional(Object as PropType<WidgetIcons>),
    viewerClaims: /* @__PURE__ */ optional(Object as PropType<ViewerClaims>),
    controls: { type: Boolean, default: true },
  },
  emits: ["error"],
  setup(props, { attrs, emit, slots, expose }) {
    const provided = useCalmLensProvided();
    const player = ref<Exposed<HTMLMediaElement>>();
    const audio = computed(() => player.value?.element as HTMLAudioElement | undefined);
    const shared = computed(() => {
      const defaults = provided?.value;
      return {
        viewerClaims:
          defaults?.viewerClaims || props.viewerClaims
            ? { ...defaults?.viewerClaims, ...props.viewerClaims }
            : undefined,
        messages:
          defaults?.messages || props.messages
            ? { ...defaults?.messages, ...props.messages }
            : undefined,
      };
    });
    const view = computed(() => getAudioView({ ...props, ...shared.value }));
    expose({
      element: audio,
      play: () => audio.value?.play(),
      pause: () => audio.value?.pause(),
    });
    return () => {
      const { class: className, style, ...rest } = attrs;
      return h("div", { "data-cl-widget": "audio", class: className, style } as never, [
        props.waveform &&
          h(CalmLensWaveform, {
            media: audio.value,
            src: props.src,
            peaks: props.peaks,
            ...shared.value,
            icons: mergeIcons(provided?.value?.icons, props.icons),
            label: rest["aria-label"] as string | undefined,
            trackOnly: !props.controls,
            theme: null,
          }),
        h(
          PlayerElement,
          {
            ...rest,
            ref: player,
            view: view.value,
            controls: props.controls && !props.waveform,
            onError: (event: Event) => emit("error", event),
          },
          slots.default && { default: slots.default },
        ),
      ]);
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
    projectId: /* @__PURE__ */ optional(String),
    initialPage: /* @__PURE__ */ optional(Object as PropType<PickerPage>),
    token: /* @__PURE__ */ optional(String),
    getToken: /* @__PURE__ */ optional(Function as PropType<PickerTokenSource>),
    tokenUrl: /* @__PURE__ */ optional(String),
    multiple: { type: Boolean, default: false },
    maxSelected: /* @__PURE__ */ optional(Number),
    accept: /* @__PURE__ */ optional(String),
    folderId: /* @__PURE__ */ optional(String),
    crop: {
      type: [Boolean, Object] as PropType<NonNullable<MediaPickerOptions["crop"]>>,
      default: false,
    },
    sources: /* @__PURE__ */ optional(
      Array as unknown as PropType<NonNullable<MediaPickerOptions["sources"]>>,
    ),
    defaultSelected: /* @__PURE__ */ optional(
      Array as unknown as PropType<NonNullable<MediaPickerOptions["defaultSelected"]>>,
    ),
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
    const innerHTML = toTrustedHtml(renderPickerPreview(first));
    const theme = serverTheme(first);
    return () => h("div", { ref: root, "data-cl-widget": "picker", ...theme, innerHTML });
  },
});
