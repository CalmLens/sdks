import { type AttachableWidget, createElementWidget } from "../ui/Attach";
import { createWidgetElement } from "../ui/ElementWidget";
import {
  createPageStrip,
  PAGE_STRIP_OPTION_NAMES,
  type PageStripOptions,
  type PageStripWidget,
  renderPageStripPreview,
} from "../ui/pages/Widget";
import { serverRoot } from "../ui/ServerTheme";

/**
 * `<calmlens-page-strip>`. A PDF's pages in a row. With `onPagesChange` they can be dragged into order, left out and added
 * back, and `onSelect` says which one was picked. It draws them with pdf.js: see `enablePdf`.
 * Set its options as properties, or as attributes for text, numbers and switches.
 */
export const CalmLensPageStripElement = /* @__PURE__ */ createWidgetElement<
  PageStripOptions,
  PageStripWidget,
  never
>({
  optionNames: PAGE_STRIP_OPTION_NAMES,
  attributes: {
    src: "text",
    selected: "number",
    rotate: "number",
    label: "text",
    disabled: "boolean",
  },

  create: createPageStrip,
  methods: [],
});
export type CalmLensPageStripElement = InstanceType<typeof CalmLensPageStripElement>;

/** A PDF's pages, for `attach`. */
export const pageStripWidget: AttachableWidget<PageStripOptions, CalmLensPageStripElement> =
  /* @__PURE__ */ createElementWidget({
    name: "page-strip",
    element: CalmLensPageStripElement,
    optionNames: PAGE_STRIP_OPTION_NAMES,
    preview: renderPageStripPreview,
    root: (options) => serverRoot("pages", options),
  });
