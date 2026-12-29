// Vue 3 components for uploads and assets: `CalmLensUploader`, `CalmLensAsset` and the
// `useCalmLensUpload` composable for your own upload UI. The uploader emits `uploaded`,
// `rejected`, `failed` and `removed`; `CalmLensAsset` emits `age-confirm-request`, `load`,
// `error`, `availability-change`, `play`, `ended` and `timeupdate`.

import {
  computed,
  defineComponent,
  getCurrentInstance,
  h,
  type MaybeRefOrGetter,
  onMounted,
  onScopeDispose,
  onUpdated,
  type PropType,
  type Ref,
  ref,
  type ShallowRef,
  type SlotsType,
  shallowRef,
  toValue,
  type VNodeArrayChildren,
  type VNodeChild,
  watch,
  watchEffect,
} from "vue";
import type { AssetAvailability, ViewerClaims } from "./client/CalmLensTypes";
import { type Exposed, ImageElement, PlayerElement } from "./media/VueParts";
import {
  type AssetDisplay,
  type AssetDocumentOptions,
  type AssetImageOptions,
  AssetSession,
  type AssetSpreadsheetOptions,
  type AssetVideoOptions,
  type AssetView,
  assetAlt,
  getAssetAspectRatio,
  getAssetImageView,
  getAssetView,
  getAssetViewKey,
  getShownAvailability,
  INSTANT_LOAD_MS,
  isImageReady,
} from "./ui/Asset";
import {
  AssetViewerMount,
  getMountedViewerOptions,
  isMountedViewerKind,
} from "./ui/AssetViewerMount";
import {
  type CalmLensUpload,
  createUploadController,
  type UploadControllerOptions,
  type UploadItem,
  type UploadSnapshot,
} from "./ui/BrowserUpload";
import { widgetButtons } from "./ui/Button";
import { mergeClassNames, syncClassNames, type WidgetClassNames } from "./ui/ClassNames";
import { toInputAccept } from "./ui/FileAccept";
import { renderFileIconSvg } from "./ui/FileIcons";
import {
  type IconName,
  iconAttributes,
  iconPath,
  mergeIcons,
  OUTCOME_ICONS,
  type WidgetIcons,
} from "./ui/Icons";
import { type LocaleInput, localeCode, localeDirection, resolveLocaleMessages } from "./ui/Locale";
import {
  type CalmLensMessages,
  describeUploader,
  describeUploadItem,
  formatMessage,
  isUploadItemBusy,
  resolveMessages,
} from "./ui/Messages";
import { ASSET_FILE_ICON_SIZE } from "./ui/Props";
import { renderViewerPreview } from "./ui/ServerPreview";
import type { SiteTheme, SiteThemeFont } from "./ui/SiteTheme";
import { type UploadController, type UploadFile, withProvidedOptions } from "./ui/UploadController";
import {
  closeUploaderDialog,
  focusUploader,
  openUploaderDialog,
  uploaderModalParts,
  uploaderSurface,
} from "./ui/UploaderModal";
import { syncUploaderTheme, uploaderThemeKey } from "./ui/UploaderTheme";
import { hasVueListener, useCalmLensProvided } from "./ui/VueContext";
import type { ViewerAsset } from "./ui/viewers";
import { CalmLensWaveform } from "./waveform/Vue";

export * from "./chat/Vue";
export * from "./comments/Vue";
export * from "./composer/Vue";
export * from "./cropper/Vue";
export * from "./filmstrip/Vue";
export * from "./media/Vue";
export * from "./pages/Vue";
export * from "./photos/Vue";
export * from "./queue/Vue";
export * from "./report/Vue";
export * from "./reviews/Vue";
export type { MountedViewerKind } from "./ui/AssetViewerMount";
export {
  AssetViewerMount,
  getMountedViewerOptions,
  isMountedViewerKind,
} from "./ui/AssetViewerMount";
export type {
  CalmLensUpload,
  UploadControllerOptions,
  UploaderProps,
  UploadItem,
  UploadSnapshot,
} from "./ui/BrowserUpload";
export { createUploadController } from "./ui/BrowserUpload";
export { widgetButtons } from "./ui/Button";
export * from "./ui/Core";
export * from "./ui/chat";
export * from "./ui/comments";
export * from "./ui/composer";
export * from "./ui/cropper";
export * from "./ui/filmstrip";
export type { HlsLoader, PdfLoaders } from "./ui/MediaLibraries";
export { enableHls, enablePdf } from "./ui/MediaLibraries";
export { MediaStreamPlayer } from "./ui/MediaStream";
export * from "./ui/pages";
export * from "./ui/photos";
export * from "./ui/picker";
export * from "./ui/queue";
export * from "./ui/report";
export * from "./ui/reviews";
export * from "./ui/ServerPreview";
export * from "./ui/SiteTheme";
export * from "./ui/ThemeColors";
export type { TimelineOptions, TimelineRange } from "./ui/timeline";
export type { CalmLensVueProvidedOptions } from "./ui/VueContext";
export { provideCalmLens } from "./ui/VueContext";
export * from "./ui/viewers";
export * from "./ui/waveform";
export * from "./viewers/Vue";
export * from "./waveform/Vue";

const icon = (name: IconName, icons?: WidgetIcons, size?: number, part?: string) =>
  h(
    "svg",
    {
      ...iconAttributes(name, icons),
      ...(size === undefined ? {} : { width: String(size), height: String(size) }),
      ...(part ? { "data-cl-part": part } : {}),
    },
    [h("path", { d: iconPath(name, icons) })],
  );

export interface UseCalmLensUploadResult<F extends UploadFile = File> {
  snapshot: Readonly<ShallowRef<UploadSnapshot<F>>>;
  controller: UploadController<F>;
  addFiles: UploadController<F>["addFiles"];
  retry: UploadController<F>["retry"];
  cancel: UploadController<F>["cancel"];
  remove: UploadController<F>["remove"];
  clear: UploadController<F>["clear"];
  start: UploadController<F>["start"];
}

/** Keeps a ref to a controller's snapshot, following the controller if it changes. */
const subscribeSnapshot = <F extends UploadFile>(
  controller: MaybeRefOrGetter<UploadController<F>>,
) => {
  const snapshot = shallowRef(toValue(controller).getSnapshot());
  watch(
    () => toValue(controller),
    (current, _previous, onCleanup) => {
      onCleanup(
        current.subscribe((next) => {
          snapshot.value = next;
        }),
      );
    },
    { immediate: true },
  );
  return snapshot;
};

/**
 * Uploads files through an uploader and keeps `snapshot` up to date as each one uploads and
 * is checked. Use it to build your own upload UI; `CalmLensUploader` is built on it. Uploads
 * still running when the component unmounts are cancelled.
 */
export const useCalmLensUpload = <F extends UploadFile = File>(
  own: MaybeRefOrGetter<UploadControllerOptions<F>>,
): UseCalmLensUploadResult<F> => {
  const provided = useCalmLensProvided();
  const options = () => withProvidedOptions(provided?.value, toValue(own));
  const controller = createUploadController(options());
  watchEffect(() => controller.setOptions(options()));
  const snapshot = subscribeSnapshot(controller);
  onScopeDispose(() => controller.clear());
  return {
    snapshot,
    controller,
    addFiles: (files) => controller.addFiles(files),
    retry: (key) => controller.retry(key),
    cancel: (key) => controller.cancel(key),
    remove: (key) => controller.remove(key),
    clear: () => controller.clear(),
    start: () => controller.start(),
  };
};

const optional = <T>(type: PropType<T>) => ({ type, default: undefined });
const messagesProp = /* @__PURE__ */ optional(Object as PropType<Partial<CalmLensMessages>>);
const localeProp = /* @__PURE__ */ optional([String, Object] as PropType<LocaleInput>);
const classNamesProp = /* @__PURE__ */ optional(Object as PropType<WidgetClassNames>);

/** Vue draws the parts, so their classes go on again after each render. */
const syncPartClasses = (
  root: Ref<HTMLElement | undefined>,
  classNames: () => WidgetClassNames | undefined,
) => {
  let had = false;
  const sync = () => {
    const next = classNames();
    if (next || had) syncClassNames(root.value, next);
    had = Boolean(next);
  };
  onMounted(sync);
  onUpdated(sync);
  return classNames;
};

/**
 * A drop zone and file list that uploads through an uploader, shows each file's progress
 * and moderation decision, and emits `uploaded` for finished uploads.
 */
export const CalmLensUploader = /* @__PURE__ */ defineComponent({
  name: "CalmLensUploader",
  props: {
    projectId: /* @__PURE__ */ optional(String),
    uploaderId: /* @__PURE__ */ optional(String),
    upload: /* @__PURE__ */ optional(Function as PropType<UploadControllerOptions["upload"]>),
    checkStatus: /* @__PURE__ */ optional(
      Function as PropType<UploadControllerOptions["checkStatus"]>,
    ),
    checkUpload: /* @__PURE__ */ optional(
      Function as PropType<UploadControllerOptions<File>["checkUpload"]>,
    ),
    createClient: /* @__PURE__ */ optional(
      Function as PropType<UploadControllerOptions["createClient"]>,
    ),
    token: /* @__PURE__ */ optional([String, Function] as PropType<
      UploadControllerOptions["token"]
    >),
    getToken: /* @__PURE__ */ optional(Function as PropType<UploadControllerOptions["getToken"]>),
    tokenUrl: /* @__PURE__ */ optional(String),
    accept: /* @__PURE__ */ optional(String),
    maxFileSizeInBytes: /* @__PURE__ */ optional(Number),
    /** @deprecated Use `maxFileSizeInBytes`, which wins when both are set. */
    maxFileSize: /* @__PURE__ */ optional(Number),
    byType: /* @__PURE__ */ optional(Object as PropType<UploadControllerOptions["byType"]>),
    crop: /* @__PURE__ */ optional([Boolean, Object] as PropType<UploadControllerOptions["crop"]>),
    resize: /* @__PURE__ */ optional(Object as PropType<UploadControllerOptions["resize"]>),
    resumable: /* @__PURE__ */ optional([Boolean, Object] as PropType<
      UploadControllerOptions["resumable"]
    >),
    autoUpload: { type: Boolean, default: true },
    multiple: { type: Boolean, default: false },
    maxFiles: /* @__PURE__ */ optional(Number),
    concurrency: /* @__PURE__ */ optional(Number),
    decisionTimeoutMs: /* @__PURE__ */ optional(Number),
    baseUrl: /* @__PURE__ */ optional(String),
    fetch: /* @__PURE__ */ optional(Function as PropType<UploadControllerOptions["fetch"]>),
    cdnBaseUrl: /* @__PURE__ */ optional(String),
    disabled: { type: Boolean, default: false },
    capture: /* @__PURE__ */ optional(String as PropType<"user" | "environment">),
    camera: { type: Boolean, default: false },
    modal: { type: Boolean, default: false },
    triggerLabel: /* @__PURE__ */ optional(String),
    locale: localeProp,
    classNames: classNamesProp,
    theme: /* @__PURE__ */ optional(Object as PropType<SiteTheme | null>),
    font: /* @__PURE__ */ optional(Object as PropType<SiteThemeFont>),
    messages: messagesProp,
    icons: Object as PropType<WidgetIcons>,
    controller: /* @__PURE__ */ optional(Object as PropType<UploadController<File>>),
  },
  emits: {
    uploaded: (_upload: CalmLensUpload) => true,
    rejected: (_item: UploadItem) => true,
    failed: (_item: UploadItem) => true,
    removed: (_item: UploadItem) => true,
  },
  setup(props, { emit, expose }) {
    const provided = useCalmLensProvided();
    const root = ref<HTMLElement>();
    const locale = computed(() => props.locale ?? provided?.value?.locale);
    const mergedMessages = computed(() => {
      const defaults = provided?.value;
      return resolveLocaleMessages(
        "uploader",
        locale.value,
        defaults?.messages || props.messages
          ? { ...defaults?.messages, ...props.messages }
          : undefined,
      );
    });
    const ownOptions = (): UploadControllerOptions<File> => {
      const defaults = provided?.value;
      return withProvidedOptions(defaults, {
        projectId: props.projectId,
        uploaderId: props.uploaderId,
        upload: props.upload,
        checkStatus: props.checkStatus,
        checkUpload: props.checkUpload,
        createClient: props.createClient,
        token: props.token,
        getToken: props.getToken,
        tokenUrl: props.tokenUrl,
        accept: props.accept,
        maxFileSizeInBytes: props.maxFileSizeInBytes,
        maxFileSize: props.maxFileSize,
        byType: props.byType,
        crop: props.crop,
        resize: props.resize,
        resumable: props.resumable,
        autoUpload: props.autoUpload,
        multiple: props.multiple,
        maxFiles: props.maxFiles,
        concurrency: props.concurrency,
        decisionTimeoutMs: props.decisionTimeoutMs,
        baseUrl: props.baseUrl,
        fetch: props.fetch,
        cdnBaseUrl: props.cdnBaseUrl,
        // The site's human check shows below the uploader, in the colour scheme the theme applied.
        element: () => uploaderSurface(root.value),
        messages: mergedMessages.value,
        icons: mergeIcons(defaults?.icons, props.icons),
        onUploaded: (value) => emit("uploaded", value),
        onRejected: (item) => emit("rejected", item),
        onFailed: (item) => emit("failed", item),
        onRemoved: (item) => emit("removed", item),
      });
    };
    // Allocate a controller only when the caller did not supply an external one.
    let ownController: UploadController<File> | undefined;
    const ensureOwn = () => (ownController ??= createUploadController(ownOptions()));
    watchEffect(() => {
      if (!props.controller) ensureOwn().setOptions(ownOptions());
    });
    onScopeDispose(() => ownController?.clear());
    const controller = computed(() => props.controller ?? ensureOwn());
    const snapshot = subscribeSnapshot(controller);
    const messages = computed(() => resolveMessages(mergedMessages.value));
    const classNames = syncPartClasses(root, () =>
      mergeClassNames(provided?.value?.classNames, props.classNames),
    );
    const dialog = ref<HTMLDialogElement>();
    const openModal = () => openUploaderDialog(dialog.value);
    const closeModal = () => closeUploaderDialog(dialog.value);
    const effectiveTheme = computed(() =>
      props.theme !== undefined ? props.theme : provided?.value?.theme,
    );
    const effectiveIcons = computed(() => mergeIcons(provided?.value?.icons, props.icons));
    const dragging = ref(false);
    const input = ref<HTMLInputElement>();
    const cameraInput = ref<HTMLInputElement>();
    // The theme applies again only when its values, or the uploader whose own it reads, change.
    watch(
      [
        root,
        controller,
        () => uploaderThemeKey({ theme: effectiveTheme.value, font: props.font }),
        () => controller.value.options.projectId,
        () => controller.value.options.uploaderId,
        () => controller.value.options.baseUrl,
        () =>
          typeof controller.value.options.token === "string" ? controller.value.options.token : "",
      ],
      ([element, current], _previous, onCleanup) => {
        if (!element) return;
        onCleanup(
          syncUploaderTheme(element, { theme: effectiveTheme.value, font: props.font }, () =>
            current.loadTheme(),
          ),
        );
      },
      { immediate: true, flush: "post", deep: true },
    );
    const openPicker = () => {
      if (!props.disabled) input.value?.click();
    };
    const openCamera = () => {
      if (!props.disabled) cameraInput.value?.click();
    };
    expose({
      element: root,
      controller,
      openPicker,
      openCamera,
      start: () => controller.value.start(),
      clear: () => controller.value.clear(),
      focus: () => focusUploader(root.value),
      openModal,
      closeModal,
    });
    const addFrom = (event: Event) => {
      const target = event.target as HTMLInputElement;
      if (target.files) controller.value.addFiles(target.files);
      target.value = "";
    };
    const onDragOver = (event: DragEvent) => {
      event.preventDefault();
      if (!props.disabled) dragging.value = true;
    };

    return () => {
      const text = messages.value;
      const queue = controller.value;
      const { multiple } = queue.options;
      const accept = toInputAccept(queue.options.accept);
      const items = snapshot.value.items;
      const view = describeUploader(snapshot.value, queue.options, text);
      const layout = [
        view.showDropzone &&
          h(
            "div",
            {
              "data-cl-part": "dropzone",
              "data-cl-dragging": dragging.value || undefined,
              "data-cl-disabled": props.disabled || undefined,
              onClick: openPicker,
              onDragover: onDragOver,
              onDragenter: onDragOver,
              onDragleave: (event: DragEvent) => {
                const zone = event.currentTarget as HTMLElement;
                if (!zone.contains(event.relatedTarget as Node | null)) dragging.value = false;
              },
              onDrop: (event: DragEvent) => {
                event.preventDefault();
                dragging.value = false;
                if (!props.disabled && event.dataTransfer) queue.addFiles(event.dataTransfer.files);
              },
              onPaste: (event: ClipboardEvent) => {
                const files = event.clipboardData?.files;
                if (!props.disabled && files?.length) queue.addFiles(files);
              },
            },
            [
              h("span", { "data-cl-part": "dropzone-icon" }, [
                icon("upload", effectiveIcons.value),
              ]),
              h("div", { "data-cl-part": "dropzone-text" }, [
                h(
                  "p",
                  { "data-cl-part": "dropzone-title" },
                  dragging.value ? text.dropzoneTitleDragging : text.dropzoneTitle,
                ),
                view.hint && h("p", { "data-cl-part": "dropzone-hint" }, view.hint),
              ]),
              h("div", { "data-cl-part": "dropzone-actions" }, [
                h(
                  "button",
                  {
                    ...widgetButtons.choose,
                    disabled: props.disabled,
                    onClick: (event: MouseEvent) => {
                      event.stopPropagation();
                      openPicker();
                    },
                  },
                  view.chooseLabel,
                ),
                props.camera &&
                  h(
                    "button",
                    {
                      ...widgetButtons.camera,
                      disabled: props.disabled,
                      onClick: (event: MouseEvent) => {
                        event.stopPropagation();
                        openCamera();
                      },
                    },
                    [icon("camera", effectiveIcons.value), text.useCamera],
                  ),
              ]),
            ],
          ),
        props.camera &&
          h("input", {
            ref: cameraInput,
            type: "file",
            hidden: true,
            accept,
            capture: "environment",
            disabled: props.disabled,
            "data-cl-camera": "",
            onChange: addFrom,
          }),
        h("input", {
          ref: input,
          type: "file",
          hidden: true,
          accept,
          multiple,
          capture: props.capture,
          disabled: props.disabled,
          onChange: (event: Event) => {
            const target = event.target as HTMLInputElement;
            if (target.files) queue.addFiles(target.files);
            target.value = "";
          },
        }),
        items.length > 0 &&
          h(
            "ul",
            { "data-cl-part": "uploads" },
            items.map((item) => {
              const itemView = describeUploadItem(item, text, effectiveIcons.value);
              return h(
                "li",
                {
                  key: item.key,
                  "data-cl-part": "upload",
                  "data-cl-stage": item.stage,
                  "data-cl-outcome": itemView.outcome,
                },
                [
                  item.previewUrl
                    ? h("span", { "data-cl-part": "upload-thumb" }, [
                        h("img", { src: item.previewUrl, alt: "" }),
                      ])
                    : h("span", {
                        "data-cl-part": "upload-thumb",
                        "data-cl-kind": "file",
                        "aria-hidden": "true",
                        innerHTML: itemView.fileIcon,
                      }),
                  h("div", { "data-cl-part": "upload-body" }, [
                    h("span", { "data-cl-part": "upload-name" }, item.file.name),
                    h("span", { "data-cl-part": "upload-size" }, itemView.size),
                    itemView.busy &&
                      h("progress", {
                        "data-cl-part": "upload-progress",
                        "aria-label": itemView.message,
                        max: 100,
                        value: itemView.progressPercent,
                      }),
                    itemView.message &&
                      h("p", { "data-cl-part": "upload-message", role: "status" }, [
                        itemView.outcome
                          ? icon(
                              OUTCOME_ICONS[itemView.outcome],
                              effectiveIcons.value,
                              14,
                              "status-icon",
                            )
                          : null,
                        h("span", itemView.message),
                      ]),
                  ]),
                  h("div", { "data-cl-part": "upload-actions" }, [
                    !view.showDropzone &&
                      h(
                        "button",
                        {
                          ...widgetButtons.chooseAnother,
                          disabled: props.disabled,
                          onClick: openPicker,
                        },
                        text.chooseAnother,
                      ),
                    itemView.canRetry &&
                      h(
                        "button",
                        {
                          ...widgetButtons.retry,
                          "aria-label": text.retry,
                          title: text.retry,
                          onClick: () => queue.retry(item.key),
                        },
                        [icon("retry", effectiveIcons.value)],
                      ),
                    h(
                      "button",
                      {
                        ...widgetButtons.remove,
                        "aria-label": itemView.removeLabel,
                        title: itemView.removeLabel,
                        onClick: () =>
                          isUploadItemBusy(item) ? queue.cancel(item.key) : queue.remove(item.key),
                      },
                      [icon("remove", effectiveIcons.value)],
                    ),
                  ]),
                ],
              );
            }),
          ),
      ];
      const label = props.triggerLabel ?? view.chooseLabel;
      return h(
        "div",
        {
          ref: root,
          "data-cl-widget": "uploader",
          class: classNames()?.root,
          lang: localeCode(locale.value),
          dir: localeDirection(locale.value),
        },
        props.modal
          ? [
              h(
                "button",
                { ...uploaderModalParts.trigger, disabled: props.disabled, onClick: openModal },
                label,
              ),
              h(
                "dialog",
                {
                  ...uploaderModalParts.dialog,
                  ref: dialog,
                  "aria-label": label,
                  onClick: (event: MouseEvent) => {
                    if (event.target === event.currentTarget) closeModal();
                  },
                },
                [
                  h("div", uploaderModalParts.header, [
                    h("h2", uploaderModalParts.title, label),
                    h(
                      "button",
                      {
                        ...uploaderModalParts.close,
                        "aria-label": text.cropCancel,
                        onClick: closeModal,
                      },
                      [icon("remove", effectiveIcons.value)],
                    ),
                  ]),
                  ...layout,
                ],
              ),
            ]
          : layout,
      );
    };
  },
});

type LoadState = "loading" | "loaded" | "error";

/**
 * Shows any asset from its asset URL (public, or signed by your server), natively in the page: an
 * image with responsive widths, a website's screenshot and link, video and audio with their
 * adaptive stream, a document, text or spreadsheet viewer, or a preview still or file icon. It
 * reads `{src}/info` once mounted, unless `info` is given, in which case the first render, on the
 * server too, is the real element. Emits `load`, `error`, `availability-change`, `play`, `ended`
 * and `timeupdate`; listen for `age-confirm-request` to show the reveal button on age-restricted
 * content. The `unavailable` and `age-gate` slots (`{ placeholderUrl, confirm }`) replace the
 * notices.
 */
export const CalmLensAsset = /* @__PURE__ */ defineComponent({
  name: "CalmLensAsset",
  props: {
    /** The asset URL, public or signed. Nothing is requested until it is set. */
    src: /* @__PURE__ */ optional(String),
    display: /* @__PURE__ */ optional(String as PropType<AssetDisplay>),
    viewerClaims: /* @__PURE__ */ optional(Object as PropType<ViewerClaims>),
    /** The asset's display info, prefetched with `getAssetInfo`. */
    info: /* @__PURE__ */ optional(Object as PropType<ViewerAsset>),
    /** Defaults to the asset's own alt text; `""` marks a decorative image. */
    alt: /* @__PURE__ */ optional(String),
    fit: /* @__PURE__ */ optional(String as PropType<"cover" | "contain">),
    aspectRatio: /* @__PURE__ */ optional(Number),
    lazy: { type: Boolean, default: true },
    fetchPriority: /* @__PURE__ */ optional(String as PropType<"high" | "low" | "auto">),
    image: /* @__PURE__ */ optional(Object as PropType<AssetImageOptions>),
    video: /* @__PURE__ */ optional(Object as PropType<AssetVideoOptions>),
    document: /* @__PURE__ */ optional(Object as PropType<AssetDocumentOptions>),
    spreadsheet: /* @__PURE__ */ optional(Object as PropType<AssetSpreadsheetOptions>),
    /** Returns a fresh asset URL from your server once a signed one expires. */
    onExpired: /* @__PURE__ */ optional(Function as PropType<() => string | Promise<string>>),
    messages: messagesProp,
    locale: localeProp,
    classNames: classNamesProp,
    icons: Object as PropType<WidgetIcons>,
  },
  slots: Object as SlotsType<{
    unavailable?: () => VNodeChild;
    "age-gate"?: (props: { placeholderUrl?: string; confirm?: () => void }) => VNodeChild;
  }>,
  emits: {
    load: () => true,
    error: (_error: Error) => true,
    "availability-change": (_availability: AssetAvailability) => true,
    "age-confirm-request": () => true,
    play: () => true,
    ended: () => true,
    timeupdate: (_currentTime: number) => true,
  },
  setup(props, { emit, slots, expose }) {
    const provided = useCalmLensProvided();
    const instance = getCurrentInstance();
    const rootRef = ref<HTMLElement>();
    const mergedIcons = computed(() => mergeIcons(provided?.value?.icons, props.icons));
    const locale = computed(() => props.locale ?? provided?.value?.locale);
    const messages = computed(() => {
      const defaults = provided?.value;
      const merged =
        defaults?.messages || props.messages
          ? { ...defaults?.messages, ...props.messages }
          : undefined;
      return resolveMessages(resolveLocaleMessages("uploader", locale.value, merged));
    });
    const classNames = syncPartClasses(rootRef, () =>
      mergeClassNames(provided?.value?.classNames, props.classNames),
    );
    const version = ref(0);
    const session = new AssetSession(() => {
      version.value++;
    });
    const options = computed(() => {
      const defaults = provided?.value;
      return {
        src: props.src,
        display: props.display,
        viewerClaims:
          defaults?.viewerClaims || props.viewerClaims
            ? { ...defaults?.viewerClaims, ...props.viewerClaims }
            : undefined,
        info: props.info,
        image: props.image,
        video: props.video,
        document: props.document,
        icons: mergedIcons.value,
        spreadsheet: props.spreadsheet,
        onExpired: props.onExpired,
        alt: props.alt,
        locale: locale.value,
      };
    });
    expose({
      element: rootRef,
      refresh: () => session.refresh(),
      play: () => media.value?.play(),
      pause: () => media.value?.pause(),
    });
    const state = computed(() => {
      void version.value;
      return session.update(options.value);
    });
    // The caller's alt, or the asset's own once its info arrives.
    const alt = computed(() => assetAlt(props.alt, state.value.info));
    const view = computed(() => getAssetView(options.value, state.value));
    const loadKey = computed(() => getAssetViewKey(view.value));
    const load = ref<LoadState>("loading");
    const loadError = ref<Error>();
    const instant = ref(false);
    let loadStartedAt = 0;
    const mounted = ref(false);
    const imageElement = ref<Exposed<HTMLImageElement>>();
    const image = computed(() => imageElement.value?.element);
    const player = ref<Exposed<HTMLMediaElement>>();
    const media = computed(() => player.value?.element);
    const viewerRoot = ref<HTMLElement>();
    const failedAt = (element: HTMLMediaElement) => ({
      position: element.currentTime || 0,
      playing: !element.paused && !element.ended,
    });
    const recoverStream = (element: HTMLMediaElement) => {
      if (!props.onExpired) return false;
      session.mediaFailed(
        failedAt(element),
        new Error(element.error?.message || "Failed to load media stream"),
      );
      return true;
    };
    const viewers = new AssetViewerMount();
    // The info is read once mounted, never during server rendering.
    watchEffect(() => {
      void state.value;
      if (mounted.value) session.load();
    });
    watch(
      [viewerRoot, view, options, state],
      () => {
        const kind = view.value.kind;
        const viewerKind = isMountedViewerKind(kind) ? kind : undefined;
        viewers.update(
          viewerRoot.value,
          viewerKind,
          getMountedViewerOptions(options.value, session, viewerKind),
          (viewerState, error) => {
            if (viewerState === "loaded") session.loaded();
            if (viewerState !== "loading") {
              loadError.value = error;
              load.value = viewerState;
            }
          },
        );
      },
      { flush: "post" },
    );
    onScopeDispose(() => {
      session.stop();
      viewers.destroy();
    });
    watch(loadKey, () => {
      load.value = "loading";
      loadError.value = undefined;
      instant.value = false;
    });
    watch(
      [loadKey, image],
      () => {
        if (!image.value) return;
        loadStartedAt = performance.now();
        if (!state.value.waiting && isImageReady(image.value)) {
          instant.value = true;
          load.value = "loaded";
        }
      },
      { flush: "post" },
    );
    watch(load, (value) => {
      if (value === "loaded") emit("load");
      if (value === "error")
        emit("error", loadError.value ?? state.value.error ?? new Error("Failed to load asset"));
    });
    // What was shown of an available asset failed to load: a load error.
    watch(
      () => state.value.failed,
      (failed) => {
        if (failed) emit("error", state.value.error ?? new Error("Failed to load asset"));
      },
    );
    const availability = computed(() => getShownAvailability(view.value, state.value));
    let emittedAvailability: AssetAvailability | undefined;
    watch(
      availability,
      (value) => {
        if (value && value !== emittedAvailability) {
          emittedAvailability = value;
          emit("availability-change", value);
        }
      },
      { immediate: true },
    );
    onMounted(() => {
      mounted.value = true;
      session.adoptFailedImage(image.value);
      const mediaFailed = session.adoptFailedMedia(media.value);
      loadStartedAt = performance.now();
      // An image that loaded before hydration or from the browser cache shows without fading.
      if (!state.value.waiting && isImageReady(image.value)) {
        instant.value = true;
        load.value = "loaded";
      } else if (!mediaFailed && session.adoptLoadedMedia(media.value)) {
        load.value = "loaded";
      }
    });
    const playerEvents = {
      onLoadedmetadata: (event: Event) => {
        session.mediaLoaded(event.target as HTMLMediaElement);
        load.value = "loaded";
      },
      onError: (event: Event) => {
        const element = event.target as HTMLMediaElement;
        session.mediaFailed(
          failedAt(element),
          new Error(element.error?.message || "Failed to load media"),
        );
      },
      onPlay: () => emit("play"),
      onEnded: () => emit("ended"),
      onTimeupdate: (event: Event) => {
        const element = event.target as HTMLMediaElement;
        emit("timeupdate", element.currentTime);
      },
    };

    return () => {
      const current = view.value;
      const text = messages.value;
      const ratio = getAssetAspectRatio(current, state.value.info, props.aspectRatio);
      const placeholderUrl =
        "placeholderUrl" in current &&
        (current.kind === "age-restricted" ||
          current.kind === "pending" ||
          (load.value !== "error" && !(load.value === "loaded" && instant.value)))
          ? current.placeholderUrl
          : undefined;
      const notice = (children: VNodeArrayChildren) =>
        h("figcaption", { "data-cl-part": "asset-notice" }, children);
      const video = props.video ?? {};
      const drawImage = (shown: Extract<AssetView, { kind: "image" | "website" }>) =>
        h(ImageElement, {
          key: loadKey.value,
          ref: imageElement,
          "data-cl-part": "asset-content",
          view: getAssetImageView(
            shown,
            { ...options.value, lazy: props.lazy, fetchPriority: props.fetchPriority },
            state.value,
          ),
          waits: state.value.waiting,
          alt: alt.value,
          onLoad: () => {
            session.loaded();
            if (load.value === "loaded") return;
            instant.value = performance.now() - loadStartedAt < INSTANT_LOAD_MS;
            load.value = "loaded";
          },
          // While it waits, only `refused` says that it won't come
          onError: () => {
            if (!state.value.waiting) session.failed(new Error("Failed to load image"));
          },
          onRefused: () => session.failed(new Error("Failed to load image")),
        });
      const viewerShown = isMountedViewerKind(current.kind) && mounted.value;
      const confirm = hasVueListener(instance?.vnode.props, "onAgeConfirmRequest")
        ? () => emit("age-confirm-request")
        : undefined;
      return h(
        "figure",
        {
          ref: rootRef,
          "data-cl-widget": "asset",
          class: classNames()?.root,
          lang: localeCode(locale.value),
          dir: localeDirection(locale.value),
          "data-cl-kind": current.kind,
          "data-cl-state": load.value,
          "data-cl-instant": instant.value ? "" : undefined,
          "data-cl-sized": ratio ? "" : undefined,
          "aria-busy": current.kind === "pending" ? "true" : undefined,
          style: {
            aspectRatio: ratio,
            "--calmlens-average-color":
              state.value.info?.content?.preview?.averageColor ?? undefined,
            "--calmlens-fit": props.fit,
          },
        },
        [
          placeholderUrl &&
            h("img", {
              "data-cl-part": "asset-placeholder",
              src: placeholderUrl,
              alt: "",
              "aria-hidden": "true",
            }),
          current.kind === "image" && drawImage(current),
          current.kind === "website" &&
            current.link &&
            h("div", { "data-cl-part": "asset-bar" }, [
              h(
                "a",
                {
                  ...widgetButtons.website,
                  href: current.link,
                  target: "_blank",
                  rel: "noopener noreferrer nofollow",
                },
                formatMessage(text.openWebsite, { host: new URL(current.link).host }),
              ),
            ]),
          current.kind === "website" &&
            h(
              "div",
              {
                "data-cl-part": "asset-scroll",
                role: "region",
                "aria-label":
                  alt.value ||
                  (current.link
                    ? new URL(current.link).host
                    : state.value.info?.name ||
                      text.openWebsite.replace(/\{host\}/g, "").trim() ||
                      undefined),
                tabindex: 0,
              },
              [drawImage(current)],
            ),
          current.kind === "audio" &&
            h(CalmLensWaveform, {
              media: media.value,
              // For its preview still, when it has one
              src: current.waveformUrl && props.src,
              peaks: current.peaks ?? [],
              duration: state.value.info?.content?.durationSeconds ?? undefined,
              viewerClaims: options.value.viewerClaims,
              messages: text,
              locale: locale.value,
              icons: options.value.icons,
              label: alt.value || undefined,
              trackOnly: video.controls === false,
              theme: null,
            }),
          (current.kind === "video" || current.kind === "audio") &&
            h(PlayerElement, {
              key: current.kind,
              ref: player,
              "data-cl-part": "asset-content",
              view: current,
              captionsLabel: text.captions,
              recoverStream,
              controls: current.kind === "video" && (video.controls ?? true),
              autoplay: video.autoPlay,
              muted: video.muted,
              loop: video.loop,
              "aria-label": alt.value || undefined,
              ...playerEvents,
            }),
          current.kind === "document" &&
            !viewerShown &&
            current.still &&
            h("img", {
              "data-cl-part": "asset-content",
              src: current.still,
              alt: alt.value,
              decoding: "async",
            }),
          current.kind === "document" &&
            !viewerShown &&
            h(
              "a",
              {
                ...widgetButtons.document,
                href: current.src,
                target: "_blank",
                rel: "noopener noreferrer",
              },
              text.openDocument,
            ),
          !mounted.value &&
            (current.kind === "text" || current.kind === "spreadsheet") &&
            h("div", {
              "data-cl-part": "asset-viewer",
              innerHTML: renderViewerPreview(
                current.kind,
                getMountedViewerOptions(options.value, session),
              ),
            }),
          // The viewer owns this element's children; Vue renders none.
          viewerShown && h("div", { ref: viewerRoot, "data-cl-part": "asset-viewer" }),
          current.kind === "file" &&
            h("span", {
              "data-cl-part": "asset-file",
              role: "img",
              "aria-label": alt.value || undefined,
              "aria-hidden": alt.value ? undefined : "true",
              innerHTML: renderFileIconSvg(
                { family: current.icon, extension: "" },
                ASSET_FILE_ICON_SIZE,
                mergedIcons.value,
              ),
            }),
          current.kind === "age-restricted" &&
            (slots["age-gate"]?.({ placeholderUrl: current.placeholderUrl, confirm }) ??
              notice([
                h("strong", text.sensitiveTitle),
                h("p", text.sensitiveBody),
                confirm && h("button", { ...widgetButtons.reveal, onClick: confirm }, text.reveal),
              ])),
          current.kind === "unavailable" &&
            (slots.unavailable?.() ??
              notice([
                h("p", [
                  icon("unavailable", mergedIcons.value),
                  h("span", { "data-cl-part": "asset-label" }, text.unavailable),
                ]),
              ])),
        ],
      );
    };
  },
});
