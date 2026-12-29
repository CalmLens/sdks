"use client";

// The page strip's pieces, for a layout of your own: `CalmLensPageStrip.Root` and what goes in it.
import {
  createPageStrip,
  PAGE_STRIP_OPTION_NAMES,
  type PageStripItem,
  type PageStripOptions,
  type PageStripState,
  type PageStripWidget,
  pageStripPieces as preview,
} from "../ui/pages/Widget";
import { createWidgetPieces } from "../ui/ReactPieces";
import { pageStripSheets } from "../ui/ReactStyleSheets";

export interface PageStripItemProps {
  /** The page it's for. Inside a list that draws each page itself, it's that one. */
  item?: PageStripItem;
}

type PageStripAction = "select" | "move" | "remove" | "add" | "retry";

export type UseCalmLensPageStripResult = PageStripState & Pick<PageStripWidget, PageStripAction>;

const created = /* @__PURE__ */ (() => {
  const { Root, piece, list, useWidget } = createWidgetPieces<
    PageStripOptions,
    PageStripState,
    PageStripWidget,
    PageStripAction
  >({
    name: "pages",
    component: "CalmLensPageStrip",
    optionNames: PAGE_STRIP_OPTION_NAMES,
    create: createPageStrip,
    preview,
    sheets: pageStripSheets,
    actions: ["select", "move", "remove", "add", "retry"],
  });
  const ofItem = {
    own: ["item"] as const,
    keyOf: ({ item }: PageStripItemProps) => {
      if (!item)
        throw new Error("[calmlens] CalmLensPageStrip.Item needs an item, or a List around it");
      return item;
    },
  };
  return {
    useWidget,
    pieces: {
      /** Runs the strip. It takes every option `CalmLensPageStrip` does, and your layout. */
      Root,
      /** What scrolls, with both lists in it. Dragging a page to its edge scrolls it. */
      Row: piece("row", "Row", "div"),
      /** The pages it keeps. Its child can be a function that draws each one with `Item`. */
      List: list<"ol", PageStripItem>("list", "List", "ol", {
        item: "item",
        items: ({ pages }) => pages,
        idOf: ({ id }) => id,
      }),
      /** The pages that were left out, which can be added back. */
      LeftOut: list<"ul", PageStripItem>("left-out", "LeftOut", "ul", {
        item: "item",
        items: ({ leftOut }) => leftOut,
        idOf: ({ id }) => id,
      }),
      Item: piece<"li", PageStripItemProps>("item", "Item", "li", ofItem),
      /** The page, drawn small, on a button that picks it. A mouse can drag it. */
      Page: piece<"button", PageStripItemProps>("page", "Page", "button", ofItem),
      /** What a finger drags a page by, with its number. */
      Handle: piece<"span", PageStripItemProps>("handle", "Handle", "span", ofItem),
      Earlier: piece<"button", PageStripItemProps>("earlier", "Earlier", "button", ofItem),
      Later: piece<"button", PageStripItemProps>("later", "Later", "button", ofItem),
      Remove: piece<"button", PageStripItemProps>("remove", "Remove", "button", ofItem),
      /** Adds a page back that was left out. */
      Add: piece<"button", PageStripItemProps>("add", "Add", "button", ofItem),
      /**
       * A line where a dragged page will go. Give it a background, and put it beside `Row` in an
       * element with `position: relative`.
       */
      Marker: piece("marker", "Marker", "div"),
      /** That the PDF is loading or couldn't be opened, and the button to try again. */
      Status: piece("status", "Status", "div"),
      /** Tells a screen reader where a page went. */
      Announcement: piece("announcement", "Announcement", "p"),
    },
  };
})();

export const pageStripPieces = /* @__PURE__ */ (() => created.pieces)();

/**
 * What the page strip around it shows, and what can be done with it, for elements of your own. Use
 * it inside `CalmLensPageStrip.Root`.
 */
export const useCalmLensPageStrip = (): UseCalmLensPageStripResult =>
  created.useWidget("useCalmLensPageStrip");
