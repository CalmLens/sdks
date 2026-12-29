// Vue asset viewers (preview): `CalmLensText`, `CalmLensDocument` and
// `CalmLensSpreadsheet`. Each mounts the shared viewer from `calmlens/ui` into its element
// once it is in the page.

import {
  defineComponent,
  getCurrentInstance,
  h,
  onBeforeUnmount,
  onMounted,
  type PropType,
  ref,
  type SetupContext,
  watch,
} from "vue";
import type { ViewerClaims } from "../client/CalmLensTypes";
import { mergeClassNames, type WidgetClassNames } from "../ui/ClassNames";
import { mergeIcons, type WidgetIcons } from "../ui/Icons";
import type { LocaleInput } from "../ui/Locale";
import { toTrustedHtml } from "../ui/TrustedHtml";
import { hasVueListener, useCalmLensProvided } from "../ui/VueContext";
import {
  ASSET_VIEWERS,
  type AssetViewer,
  type AssetViewerName,
  type AssetViewerOptionsByKind,
  type PdfAssetOptions,
  type ViewerAsset,
  type ViewerMessages,
} from "../ui/viewers";
import { renderViewerPreview } from "../ui/viewers/Preview";

const optional = <T>(type: PropType<T>) => ({ type, default: undefined });

const COMMON_VIEWER_PROPS = {
  /** The asset URL, public or signed. */
  src: { type: String, required: true as const },
  /** The asset's display info (`getAssetInfo`), or the asset from the API. */
  asset: { type: Object as PropType<ViewerAsset>, required: true as const },
  /** Returns a fresh asset URL once a signed one expires. */
  onExpired: /* @__PURE__ */ optional(Function as PropType<() => string | Promise<string>>),
  viewerClaims: /* @__PURE__ */ optional(Object as PropType<ViewerClaims>),
  label: /* @__PURE__ */ optional(String),
  icons: /* @__PURE__ */ optional(Object as PropType<WidgetIcons>),
  messages: /* @__PURE__ */ optional(Object as PropType<Partial<ViewerMessages>>),
  classNames: /* @__PURE__ */ optional(Object as PropType<WidgetClassNames>),
  locale: /* @__PURE__ */ optional([String, Object] as PropType<LocaleInput>),
};

const TEXT_VIEWER_PROPS = {
  ...COMMON_VIEWER_PROPS,
  /** Text already available in memory. */
  text: /* @__PURE__ */ optional(String),
  /** Custom text loader. */
  getText: /* @__PURE__ */ optional(Function as PropType<() => Promise<string>>),
};

const DOCUMENT_VIEWER_PROPS = {
  ...COMMON_VIEWER_PROPS,
  /** Where pdf.js loads its worker, fonts and decoders from. */
  pdf: /* @__PURE__ */ optional(Object as PropType<PdfAssetOptions>),
  /** The page shown first. */
  initialPage: /* @__PURE__ */ optional(Number),
};

const SPREADSHEET_VIEWER_PROPS = {
  ...COMMON_VIEWER_PROPS,
  /** Extracted spreadsheet text already available in memory. */
  text: /* @__PURE__ */ optional(String),
  /** Custom extracted text loader. */
  getText: /* @__PURE__ */ optional(Function as PropType<() => Promise<string>>),
  /** Rows shown at a time. */
  pageSize: /* @__PURE__ */ optional(Number),
};

const setupViewer =
  <K extends AssetViewerName>(kind: K) =>
  (props: Record<string, any>, { emit, expose }: SetupContext<{ unavailable: () => true }>) => {
    const provided = useCalmLensProvided();
    const instance = getCurrentInstance();
    const root = ref<HTMLElement>();
    let mounted: AssetViewer<AssetViewerOptionsByKind[K]> | undefined;
    const options = (): AssetViewerOptionsByKind[K] => {
      const defaults = provided?.value;
      return {
        ...props,
        viewerClaims:
          defaults?.viewerClaims || props.viewerClaims
            ? { ...defaults?.viewerClaims, ...props.viewerClaims }
            : undefined,
        messages:
          defaults?.messages || props.messages
            ? { ...defaults?.messages, ...props.messages }
            : undefined,
        icons: mergeIcons(defaults?.icons, props.icons),
        classNames: mergeClassNames(defaults?.classNames, props.classNames),
        locale: props.locale ?? defaults?.locale,
        onUnavailable: hasVueListener(instance?.vnode.props, "onUnavailable")
          ? () => emit("unavailable")
          : undefined,
      } as unknown as AssetViewerOptionsByKind[K];
    };
    onMounted(() => {
      mounted = ASSET_VIEWERS[kind](root.value!, options());
    });
    // The viewer loads again only when what it shows changed.
    watch(
      () => [props, provided?.value] as const,
      () => mounted?.update(options()),
      { deep: true },
    );
    onBeforeUnmount(() => {
      mounted?.destroy();
      mounted = undefined;
    });
    expose({ element: root });
    const innerHTML = toTrustedHtml(renderViewerPreview(kind, options()));
    return () =>
      h("div", { ref: root, "data-cl-widget": "viewer", "data-cl-kind": kind, innerHTML });
  };

/** Shows a text asset's text, escaped, in a scrolling region. */
export const CalmLensText = /* @__PURE__ */ defineComponent({
  name: "CalmLensText",
  props: TEXT_VIEWER_PROPS,
  emits: { unavailable: () => true },
  setup: /* @__PURE__ */ setupViewer("text"),
});

/** Shows a PDF, or a document rendered as one, a page at a time with pdf.js (loaded lazily). */
export const CalmLensDocument = /* @__PURE__ */ defineComponent({
  name: "CalmLensDocument",
  props: DOCUMENT_VIEWER_PROPS,
  emits: { unavailable: () => true },
  setup: /* @__PURE__ */ setupViewer("document"),
});

/** Shows a spreadsheet's sheets as tabs and paged tables, from its extracted text. */
export const CalmLensSpreadsheet = /* @__PURE__ */ defineComponent({
  name: "CalmLensSpreadsheet",
  props: SPREADSHEET_VIEWER_PROPS,
  emits: { unavailable: () => true },
  setup: /* @__PURE__ */ setupViewer("spreadsheet"),
});

export {
  /** @deprecated Use `CalmLensDocument`. */
  CalmLensDocument as CalmLensDocumentViewer,
  /** @deprecated Use `CalmLensSpreadsheet`. */
  CalmLensSpreadsheet as CalmLensSpreadsheetViewer,
  /** @deprecated Use `CalmLensText`. */
  CalmLensText as CalmLensTextViewer,
};
