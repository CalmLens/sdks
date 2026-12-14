// `CalmLensComposer`: the text and media composer widget for Vue.

import {
  defineComponent,
  getCurrentInstance,
  h,
  onBeforeUnmount,
  onMounted,
  type PropType,
  ref,
  watch,
} from "vue";
import type { ComposerMessages } from "../ui/composer/Messages";
import {
  type ComposerBundleStart,
  type ComposerOptions,
  type ComposerSubmission,
  type ComposerSubmittedResult,
  type ComposerWidget,
  createComposer,
} from "../ui/composer/Widget";
import { mergeIcons, type WidgetIcons } from "../ui/Icons";
import { renderComposerPreview } from "../ui/ServerPreview";
import type { SiteTheme, SiteThemeFont } from "../ui/SiteTheme";
import type { UploadControllerOptions } from "../ui/UploadController";
import { hasVueListener, useCalmLensProvided } from "../ui/VueContext";

const optional = <T>(type: PropType<T>) => ({ type, default: undefined });

/**
 * A text and media composer widget. Supports `v-model`, custom submit handlers (`onSubmit`),
 * direct asset uploads via `uploaderId` and `token`, and bundle uploads via `startAttachments`.
 * Emits `update:modelValue`, `submitted`, `change`, `attachments-change`, `cancel` and `error`.
 */
export const CalmLensComposer = defineComponent({
  name: "CalmLensComposer",
  props: {
    modelValue: optional(String),
    value: optional(String),
    defaultValue: optional(String),
    label: optional(String),
    placeholder: optional(String),
    rows: optional(Number),
    maxLength: optional(Number),
    accept: optional(String),
    multiple: { type: Boolean, default: false },
    maxFiles: optional(Number),
    maxFileSize: optional(Number),
    allowEmpty: { type: Boolean, default: false },
    clearOnSubmit: { type: Boolean, default: true },
    disabled: { type: Boolean, default: false },
    submitLabel: optional(String),
    cancelLabel: optional(String),
    attachments: { type: Boolean, default: true },
    projectId: optional(String),
    uploaderId: optional(String),
    token: optional([String, Function] as PropType<UploadControllerOptions<File>["token"]>),
    getToken: optional(Function as PropType<UploadControllerOptions<File>["getToken"]>),
    tokenUrl: optional(String),
    baseUrl: optional(String),
    cdnBaseUrl: optional(String),
    humanCheck: optional(Function as PropType<UploadControllerOptions<File>["humanCheck"]>),
    createUploadClient: optional(
      Function as PropType<UploadControllerOptions<File>["createClient"]>,
    ),
    upload: optional(Function as PropType<UploadControllerOptions<File>["upload"]>),
    startAttachments: optional(Function as PropType<() => Promise<ComposerBundleStart>>),
    theme: optional(Object as PropType<SiteTheme | null>),
    font: optional(Object as PropType<SiteThemeFont>),
    messages: optional(Object as PropType<Partial<ComposerMessages>>),
    icons: optional(Object as PropType<WidgetIcons>),
    onSubmit: optional(
      Function as PropType<(submission: ComposerSubmission) => void | Promise<void>>,
    ),
  },
  emits: {
    "update:modelValue": (_value: string) => true,
    submitted: (_result: ComposerSubmittedResult) => true,
    change: (_text: string) => true,
    "attachments-change": (_files: readonly File[]) => true,
    cancel: () => true,
    error: (_error: unknown) => true,
  },
  setup(props, { emit, expose }) {
    const provided = useCalmLensProvided();
    const instance = getCurrentInstance();
    const root = ref<HTMLElement>();
    let composer: ComposerWidget | undefined;
    const options = (): ComposerOptions => {
      const defaults = provided?.value;
      const effectiveValue = props.modelValue !== undefined ? props.modelValue : props.value;
      return {
        ...props,
        value: effectiveValue,
        projectId: props.projectId ?? defaults?.projectId,
        uploaderId: props.uploaderId ?? defaults?.uploaderId,
        token: props.token ?? defaults?.token,
        getToken: props.getToken ?? defaults?.getToken,
        tokenUrl: props.tokenUrl ?? defaults?.tokenUrl,
        baseUrl: props.baseUrl ?? defaults?.baseUrl,
        cdnBaseUrl: props.cdnBaseUrl ?? defaults?.cdnBaseUrl,
        createUploadClient: props.createUploadClient ?? defaults?.createClient,
        upload: props.upload ?? defaults?.upload,
        theme: props.theme !== undefined ? props.theme : defaults?.theme,
        icons: mergeIcons(defaults?.icons, props.icons),
        onChange: (text) => {
          emit("update:modelValue", text);
          emit("change", text);
        },
        onAttachmentsChange: (files) => emit("attachments-change", files),
        onSubmitted: (result) => emit("submitted", result),
        onCancel: hasVueListener(instance?.vnode.props, "onCancel")
          ? () => emit("cancel")
          : undefined,
        onError: (error) => emit("error", error),
      };
    };
    onMounted(() => {
      composer = createComposer(root.value!, options());
    });
    watch(
      () => [props, provided?.value] as const,
      () => composer?.update(options()),
      { deep: true },
    );
    onBeforeUnmount(() => {
      composer?.destroy();
      composer = undefined;
    });
    expose({
      element: root,
      get value() {
        return composer?.value ?? "";
      },
      get files() {
        return composer?.files ?? [];
      },
      clear: () => composer?.clear(),
      focus: () => composer?.focus(),
    });
    const innerHTML = renderComposerPreview(options());
    return () => h("div", { ref: root, "data-cl-widget": "composer", innerHTML });
  },
});
