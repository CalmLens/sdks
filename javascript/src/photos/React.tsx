"use client";

import {
  createPhotoEditor,
  PHOTO_EDITOR_OPTION_NAMES,
  type PhotoEditorOptions,
  type PhotoEditorWidget,
  renderPhotoEditorPreview,
} from "../ui/photos/Widget";
import { photoEditorSheets } from "../ui/ReactStyleSheets";
import { createWidgetComponent, type WidgetProps } from "../ui/ReactWidget";
import { withUploadDefaults } from "../ui/UploadDefaults";
import { photoEditorPieces } from "./Pieces";

export type CalmLensPhotoEditorHandle = Pick<PhotoEditorWidget, "openPicker">;
export type CalmLensPhotoEditorProps = WidgetProps<PhotoEditorOptions>;

/** The photo editor with its own layout. */
const StyledPhotoEditor = /* @__PURE__ */ createWidgetComponent<
  PhotoEditorOptions,
  PhotoEditorWidget,
  keyof CalmLensPhotoEditorHandle
>({
  name: "photos",
  displayName: "CalmLensPhotoEditor",
  optionNames: PHOTO_EDITOR_OPTION_NAMES,
  create: createPhotoEditor,
  methods: ["openPicker"],
  sheets: photoEditorSheets,
  provide: withUploadDefaults,
  preview: renderPhotoEditorPreview,
});

/**
 * A profile's photos: add, remove and reorder them, with each one checked as it uploads.
 *
 * For a layout of your own, put its pieces inside `CalmLensPhotoEditor.Root`.
 */
export const CalmLensPhotoEditor = /* @__PURE__ */ Object.assign(
  StyledPhotoEditor,
  photoEditorPieces,
);

export {
  type PhotoEditorItemProps,
  type UseCalmLensPhotoEditorResult,
  useCalmLensPhotoEditor,
} from "./Pieces";
