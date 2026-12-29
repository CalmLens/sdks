"use client";

// The photo editor's pieces, for a layout of your own: `CalmLensPhotoEditor.Root` and what goes in it.
import {
  createPhotoEditor,
  PHOTO_EDITOR_OPTION_NAMES,
  type PhotoEditorItem,
  type PhotoEditorOptions,
  type PhotoEditorState,
  type PhotoEditorWidget,
  photoEditorPieces as preview,
} from "../ui/photos/Widget";
import { createWidgetPieces } from "../ui/ReactPieces";
import { photoEditorSheets } from "../ui/ReactStyleSheets";
import { withUploadDefaults } from "../ui/UploadDefaults";

export interface PhotoEditorItemProps {
  /** The photo it's for. Inside a list that draws each photo itself, it's that one. */
  item?: PhotoEditorItem;
}

type PhotoEditorAction = "openPicker" | "addFiles" | "remove" | "move" | "retry";

export type UseCalmLensPhotoEditorResult = PhotoEditorState &
  Pick<PhotoEditorWidget, PhotoEditorAction>;

const created = /* @__PURE__ */ (() => {
  const { Root, piece, list, useWidget } = createWidgetPieces<
    PhotoEditorOptions,
    PhotoEditorState,
    PhotoEditorWidget,
    PhotoEditorAction
  >({
    name: "photos",
    component: "CalmLensPhotoEditor",
    optionNames: PHOTO_EDITOR_OPTION_NAMES,
    create: createPhotoEditor,
    preview,
    sheets: photoEditorSheets,
    provide: withUploadDefaults,
    actions: ["openPicker", "addFiles", "remove", "move", "retry"],
  });
  const ofItem = {
    own: ["item"] as const,
    keyOf: ({ item }: PhotoEditorItemProps) => {
      if (!item)
        throw new Error("[calmlens] CalmLensPhotoEditor.Item needs an item, or a List around it");
      return item;
    },
  };
  return {
    useWidget,
    pieces: {
      /** Runs the editor. It takes every option `CalmLensPhotoEditor` does, and your layout. */
      Root,
      /**
       * The photos, and those on their way. Files can be dropped on it. Its child can be a function
       * that draws each one with `Item`.
       */
      List: list<"ul", PhotoEditorItem>("list", "List", "ul", {
        item: "item",
        items: ({ items }) => items,
        idOf: ({ id }) => id,
      }),
      /** One photo, which can be dragged to another's place. */
      Item: piece<"li", PhotoEditorItemProps>("item", "Item", "li", ofItem),
      ItemImage: piece<"img" | "span", PhotoEditorItemProps>(
        "item-image",
        "ItemImage",
        ({ item }) => (item?.url ? "img" : "span"),
        ofItem,
      ),
      /** That a photo is uploading, being checked or refused, and the button to try again. */
      ItemStatus: piece<"p" | "div", PhotoEditorItemProps>(
        "item-status",
        "ItemStatus",
        ({ item }) => (item?.upload ? "div" : "p"),
        ofItem,
      ),
      /** Marks the main photo, which is the first. */
      Main: piece<"span", PhotoEditorItemProps>("main", "Main", "span", ofItem),
      /** Removes a photo, or cancels its upload. */
      Remove: piece<"button", PhotoEditorItemProps>("remove", "Remove", "button", ofItem),
      Earlier: piece<"button", PhotoEditorItemProps>("earlier", "Earlier", "button", ofItem),
      Later: piece<"button", PhotoEditorItemProps>("later", "Later", "button", ofItem),
      /** Opens the browser's file picker, while there's room for another photo. */
      Add: piece("add", "Add", "button"),
      /** Why a file or a change was refused. */
      Error: piece("error", "Error", "p"),
      /** Tells a screen reader where a photo went. */
      Announcement: piece("announcement", "Announcement", "p"),
    },
  };
})();

export const photoEditorPieces = /* @__PURE__ */ (() => created.pieces)();

/**
 * What the photo editor around it shows, and what can be done with it, for elements of your own.
 * Use it inside `CalmLensPhotoEditor.Root`.
 */
export const useCalmLensPhotoEditor = (): UseCalmLensPhotoEditorResult =>
  created.useWidget("useCalmLensPhotoEditor");
