"use client";

import {
  createPageStrip,
  PAGE_STRIP_OPTION_NAMES,
  type PageStripOptions,
  type PageStripWidget,
  renderPageStripPreview,
} from "../ui/pages/Widget";
import { pageStripSheets } from "../ui/ReactStyleSheets";
import { createWidgetComponent, type WidgetProps } from "../ui/ReactWidget";
import { pageStripPieces } from "./Pieces";

export type CalmLensPageStripProps = WidgetProps<PageStripOptions>;

/** The page strip with its own layout. */
const StyledPageStrip = /* @__PURE__ */ createWidgetComponent<
  PageStripOptions,
  PageStripWidget,
  never
>({
  name: "pages",
  displayName: "CalmLensPageStrip",
  optionNames: PAGE_STRIP_OPTION_NAMES,
  create: createPageStrip,
  methods: [],
  sheets: pageStripSheets,
  preview: renderPageStripPreview,
});

/**
 * A PDF's pages in a row. With `onPagesChange` they can be dragged into order, left out and added
 * back, and `onSelect` says which one was picked. It draws them with pdf.js: see `enablePdf`.
 *
 * For a layout of your own, put its pieces inside `CalmLensPageStrip.Root`.
 */
export const CalmLensPageStrip = /* @__PURE__ */ Object.assign(StyledPageStrip, pageStripPieces);

export {
  type PageStripItemProps,
  type UseCalmLensPageStripResult,
  useCalmLensPageStrip,
} from "./Pieces";
