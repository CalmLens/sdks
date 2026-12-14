// Vue asset viewers (preview): `CalmLensTextViewer`, `CalmLensDocumentViewer` and
// `CalmLensSpreadsheetViewer`. Each mounts the shared viewer from `calmlens/ui` into its element
// once it is in the page.

import { defineComponent, h, onBeforeUnmount, onMounted, type PropType, ref, watch } from "vue";
import type { ViewerClaims } from "../client/CalmLensTypes";
import type { WidgetIcons } from "../ui/Icons";
import { renderViewerPreview } from "../ui/ServerPreview";
import {
  ASSET_VIEWERS,
  type AssetViewer,
  type AssetViewerName,
  type PdfAssetOptions,
  type ViewerAsset,
  type ViewerMessages,
} from "../ui/viewers";

const optional = <T>(type: PropType<T>) => ({ type, default: undefined });

const viewer = <K extends AssetViewerName>(name: string, kind: K) =>
  defineComponent({
    name,
    props: {
      /** The asset URL, public or signed. */
      src: { type: String, required: true as const },
      /** The asset's display info (`getAssetInfo`), or the asset from the API. */
      asset: { type: Object as PropType<ViewerAsset>, required: true as const },
      /** Returns a fresh asset URL once a signed one expires. */
      onExpired: optional(Function as PropType<() => string | Promise<string>>),
      onUnavailable: optional(Function as PropType<() => void>),
      viewerClaims: optional(Object as PropType<ViewerClaims>),
      label: optional(String),
      icons: optional(Object as PropType<WidgetIcons>),
      messages: optional(Object as PropType<Partial<ViewerMessages>>),
      /** Text and spreadsheets: text your app already has. */
      text: optional(String),
      /** Text and spreadsheets: reads the text yourself. */
      getText: optional(Function as PropType<() => Promise<string>>),
      /** Spreadsheets: rows shown at a time. */
      pageSize: optional(Number),
      /** Documents: where pdf.js loads its worker, fonts and decoders from. */
      pdf: optional(Object as PropType<PdfAssetOptions>),
      /** Documents: the page shown first. */
      initialPage: optional(Number),
    },
    setup(props) {
      const root = ref<HTMLElement>();
      let mounted: AssetViewer<never> | undefined;
      const options = () => ({ ...props }) as never;
      onMounted(() => {
        mounted = ASSET_VIEWERS[kind](root.value!, options()) as AssetViewer<never>;
      });
      // The viewer loads again only when what it shows changed.
      watch(options, (next) => mounted?.update(next));
      onBeforeUnmount(() => {
        mounted?.destroy();
        mounted = undefined;
      });
      const innerHTML = renderViewerPreview(kind, props);
      return () =>
        h("div", { ref: root, "data-cl-widget": "viewer", "data-cl-kind": kind, innerHTML });
    },
  });

/** Shows a text asset's text, escaped, in a scrolling region. */
export const CalmLensTextViewer = viewer("CalmLensTextViewer", "text");
/** Shows a PDF, or a document rendered as one, a page at a time with pdf.js (loaded lazily). */
export const CalmLensDocumentViewer = viewer("CalmLensDocumentViewer", "document");
/** Shows a spreadsheet's sheets as tabs and paged tables, from its extracted text. */
export const CalmLensSpreadsheetViewer = viewer("CalmLensSpreadsheetViewer", "spreadsheet");
