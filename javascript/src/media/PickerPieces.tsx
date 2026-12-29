"use client";

// The media picker's pieces, for a layout of your own: `CalmLensMediaPicker.Root` and what goes in it.
import type { PickedAsset } from "../ui/picker/Api";
import {
  createMediaPicker,
  MEDIA_PICKER_OPTION_NAMES,
  type MediaPicker,
  type MediaPickerOptions,
  type MediaPickerState,
  pickerPreview,
} from "../ui/picker/Widget";
import { createWidgetPieces } from "../ui/ReactPieces";
import { pickerSheets } from "../ui/ReactStyleSheets";
import { isSafeMediaUrl } from "../ui/SafeUrl";

export interface MediaPickerSourceProps {
  /** Which of `sources` it's for, by `id`. Defaults to the first. */
  source?: string;
}

export interface MediaPickerItemProps extends MediaPickerSourceProps {
  /** The file it's for. Inside a grid that draws each file itself, it's that one. */
  asset?: PickedAsset;
}

type PickerAction =
  | "toggle"
  | "select"
  | "clearSelection"
  | "setSearch"
  | "openFolder"
  | "loadMore"
  | "addFiles"
  | "setCrop"
  | "edit"
  | "remove"
  | "openPanel";

export type UseCalmLensMediaPickerResult = MediaPickerState & Pick<MediaPicker, PickerAction>;

const created = /* @__PURE__ */ (() => {
  const { Root, piece, list, useWidget } = createWidgetPieces<
    MediaPickerOptions,
    MediaPickerState,
    MediaPicker,
    PickerAction
  >({
    name: "picker",
    component: "CalmLensMediaPicker",
    optionNames: MEDIA_PICKER_OPTION_NAMES,
    create: createMediaPicker,
    preview: pickerPreview,
    sheets: pickerSheets,
    provide: ({ baseUrl }) => ({ baseUrl }),
    actions: [
      "toggle",
      "select",
      "clearSelection",
      "setSearch",
      "openFolder",
      "loadMore",
      "addFiles",
      "setCrop",
      "edit",
      "remove",
      "openPanel",
    ],
  });
  const ofSource = {
    own: ["source"] as const,
    keyOf: ({ source }: MediaPickerSourceProps) => source,
  };
  const ofAsset = {
    own: ["asset", "source"] as const,
    keyOf: ({ asset, source }: MediaPickerItemProps) => {
      if (!asset)
        throw new Error("[calmlens] CalmLensMediaPicker.Item needs an asset, or a Grid around it");
      return { asset, source };
    },
  };
  return {
    useWidget,
    pieces: {
      /** Runs the picker. It takes every option `CalmLensMediaPicker` does, and your layout. */
      Root,
      /** What to hide while the panel is open. Files can also be dropped on it. */
      Browse: piece("browse", "Browse", "div"),
      Search: piece("search", "Search", "input"),
      /** Adds files, when the source's token allows it. */
      Upload: piece<"button", MediaPickerSourceProps>("upload", "Upload", "button", ofSource),
      /** Files on their way. */
      Uploads: piece<"ul", MediaPickerSourceProps>("uploads", "Uploads", "ul", ofSource),
      /** The way back from an open folder. */
      Path: piece<"nav", MediaPickerSourceProps>("path", "Path", "nav", ofSource),
      Folders: piece<"ul", MediaPickerSourceProps>("folders", "Folders", "ul", ofSource),
      /** A source's files. Its child can be a function that draws each one with `Item`. */
      Grid: list<"div", PickedAsset, MediaPickerSourceProps>("grid", "Grid", "div", {
        ...ofSource,
        item: "asset",
        items: ({ sources }, { source }) =>
          (source === undefined ? sources[0] : sources.find(({ id }) => id === source))?.assets ??
          [],
        idOf: ({ id }) => id,
      }),
      Item: piece<"div", MediaPickerItemProps>("item", "Item", "div", ofAsset),
      ItemImage: piece<"img" | "span", MediaPickerItemProps>(
        "item-image",
        "ItemImage",
        ({ asset }) => (asset?.previewUrl && isSafeMediaUrl(asset.previewUrl) ? "img" : "span"),
        ofAsset,
      ),
      ItemName: piece<"span", MediaPickerItemProps>("item-name", "ItemName", "span", ofAsset),
      /** That a file is cropped, being checked or unavailable. */
      ItemStatus: piece<"span", MediaPickerItemProps>("item-status", "ItemStatus", "span", ofAsset),
      /** That a source is loading, empty or couldn't load, and the button for more of it. */
      Status: piece<"div", MediaPickerSourceProps>("status", "Status", "div", ofSource),
      /** How many files are chosen. */
      Count: piece("count", "Count", "span"),
      Crop: piece("crop", "Crop", "button"),
      Edit: piece("edit", "Edit", "button"),
      Delete: piece("delete", "Delete", "button"),
      Cancel: piece("cancel", "Cancel", "button"),
      Select: piece("select", "Select", "button"),
      /** Crops, edits or deletes the chosen file, while one of those is open. */
      Panel: piece("panel", "Panel", "div"),
    },
  };
})();

export const pickerPieces = /* @__PURE__ */ (() => created.pieces)();

/**
 * What the picker around it shows, and what can be done with it, for elements of your own. Use it
 * inside `CalmLensMediaPicker.Root`.
 */
export const useCalmLensMediaPicker = (): UseCalmLensMediaPickerResult =>
  created.useWidget("useCalmLensMediaPicker");
