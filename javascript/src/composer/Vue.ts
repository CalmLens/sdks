// `CalmLensComposer`: the text and media composer widget for Vue.

import { defineComponent, h, onBeforeUnmount, onMounted, type PropType, ref, watch } from "vue";
import type { ComposerMessages } from "../ui/composer/Messages";
import {
  type ComposerBundleStart,
  type ComposerOptions,
  type ComposerSubmission,
  type ComposerSubmittedResult,
  type ComposerWidget,
  createComposer,
} from "../ui/composer/Widget";
import type { WidgetIcons } from "../ui/Icons";
import { renderComposerPreview } from "../ui/ServerPreview";
import type { SiteTheme, SiteThemeFont } from "../ui/SiteTheme";
import type { UploadControllerOptions } from "../ui/UploadController";

const optional = <T>(type: PropType<T>) => ({ type, default: undefined });

/**
 * A text and media composer widget. Supports custom submit handlers (`onSubmit`), direct asset
 * uploads via `uploaderId` and `token`, and bundle uploads via `startAttachments`. Emits
 * `submitted`, `change`, `attachments-change` and `error`.
 */
export const CalmLensComposer = defineComponent({
  name: "CalmLensComposer",
  props: {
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
    uploaderId: optional(String),
    token: optional([String, Function] as PropType<UploadControllerOptions<File>["token"]>),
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
    onCancel: optional(Function as PropType<() => void>),
  },
  emits: {
    submitted: (_result: ComposerSubmittedResult) => true,
    change: (_text: string) => true,
    "attachments-change": (_files: readonly File[]) => true,
    error: (_error: unknown) => true,
  },
  setup(props, { emit }) {
    const root = ref<HTMLElement>();
    let composer: ComposerWidget | undefined;
    const options = (): ComposerOptions => ({
      ...props,
      onChange: (text) => emit("change", text),
      onAttachmentsChange: (files) => emit("attachments-change", files),
      onSubmitted: (result) => emit("submitted", result),
      onError: (error) => emit("error", error),
    });
    onMounted(() => {
      composer = createComposer(root.value!, options());
    });
    watch(
      () => ({ ...props }),
      () => composer?.update(options()),
    );
    onBeforeUnmount(() => {
      composer?.destroy();
      composer = undefined;
    });
    const innerHTML = renderComposerPreview(props);
    return () => h("div", { ref: root, class: "calmlens-composer-host", innerHTML });
  },
});
