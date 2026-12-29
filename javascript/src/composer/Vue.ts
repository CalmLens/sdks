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
import { mergeClassNames, type WidgetClassNames } from "../ui/ClassNames";
import type { ComposerMessages } from "../ui/composer/Messages";
import { renderComposerPreview } from "../ui/composer/Preview";
import {
  type ComposerBundleStart,
  type ComposerOptions,
  type ComposerSubmission,
  type ComposerSubmittedResult,
  type ComposerWidget,
  createComposer,
} from "../ui/composer/Widget";
import { mergeIcons, type WidgetIcons } from "../ui/Icons";
import type { LocaleInput } from "../ui/Locale";
import { serverTheme } from "../ui/ServerTheme";
import type { SiteTheme, SiteThemeFont } from "../ui/SiteTheme";
import { toTrustedHtml } from "../ui/TrustedHtml";
import type { UploadControllerOptions } from "../ui/UploadController";
import { hasVueListener, useCalmLensProvided } from "../ui/VueContext";

const optional = <T>(type: PropType<T>) => ({ type, default: undefined });

/**
 * A text and media composer widget. Supports `v-model`, custom submit handlers (`onSubmit`),
 * direct asset uploads via `uploaderId` and `token`, and bundle uploads via `startAttachments`.
 * Emits `update:modelValue`, `submitted`, `change`, `attachments-change`, `cancel` and `error`.
 */
export const CalmLensComposer = /* @__PURE__ */ defineComponent({
  name: "CalmLensComposer",
  props: {
    modelValue: /* @__PURE__ */ optional(String),
    value: /* @__PURE__ */ optional(String),
    defaultValue: /* @__PURE__ */ optional(String),
    label: /* @__PURE__ */ optional(String),
    placeholder: /* @__PURE__ */ optional(String),
    rows: /* @__PURE__ */ optional(Number),
    maxLength: /* @__PURE__ */ optional(Number),
    submitOnEnter: { type: Boolean, default: false },
    accept: /* @__PURE__ */ optional(String),
    multiple: { type: Boolean, default: false },
    maxFiles: /* @__PURE__ */ optional(Number),
    maxFileSizeInBytes: /* @__PURE__ */ optional(Number),
    /** @deprecated Use `maxFileSizeInBytes`, which wins when both are set. */
    maxFileSize: /* @__PURE__ */ optional(Number),
    allowEmpty: { type: Boolean, default: false },
    clearOnSubmit: { type: Boolean, default: true },
    disabled: { type: Boolean, default: false },
    submitLabel: /* @__PURE__ */ optional(String),
    cancelLabel: /* @__PURE__ */ optional(String),
    attachments: { type: Boolean, default: true },
    projectId: /* @__PURE__ */ optional(String),
    uploaderId: /* @__PURE__ */ optional(String),
    token: /* @__PURE__ */ optional([String, Function] as PropType<
      UploadControllerOptions<File>["token"]
    >),
    getToken: /* @__PURE__ */ optional(
      Function as PropType<UploadControllerOptions<File>["getToken"]>,
    ),
    tokenUrl: /* @__PURE__ */ optional(String),
    baseUrl: /* @__PURE__ */ optional(String),
    cdnBaseUrl: /* @__PURE__ */ optional(String),
    humanCheck: /* @__PURE__ */ optional(
      Function as PropType<UploadControllerOptions<File>["humanCheck"]>,
    ),
    createUploadClient: /* @__PURE__ */ optional(
      Function as PropType<UploadControllerOptions<File>["createClient"]>,
    ),
    upload: /* @__PURE__ */ optional(Function as PropType<UploadControllerOptions<File>["upload"]>),
    startAttachments: /* @__PURE__ */ optional(
      Function as PropType<() => Promise<ComposerBundleStart>>,
    ),
    theme: /* @__PURE__ */ optional(Object as PropType<SiteTheme | null>),
    font: /* @__PURE__ */ optional(Object as PropType<SiteThemeFont>),
    messages: /* @__PURE__ */ optional(Object as PropType<Partial<ComposerMessages>>),
    icons: /* @__PURE__ */ optional(Object as PropType<WidgetIcons>),
    classNames: /* @__PURE__ */ optional(Object as PropType<WidgetClassNames>),
    locale: /* @__PURE__ */ optional([String, Object] as PropType<LocaleInput>),
    onSubmit: /* @__PURE__ */ optional(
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
        classNames: mergeClassNames(defaults?.classNames, props.classNames),
        locale: props.locale ?? defaults?.locale,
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
    const first = options();
    const innerHTML = toTrustedHtml(renderComposerPreview(first));
    const theme = serverTheme(first);
    return () => h("div", { ref: root, "data-cl-widget": "composer", ...theme, innerHTML });
  },
});
