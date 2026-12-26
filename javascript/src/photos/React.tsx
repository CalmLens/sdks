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

export type CalmLensPhotoEditorHandle = Pick<PhotoEditorWidget, "openPicker">;
export type CalmLensPhotoEditorProps = WidgetProps<PhotoEditorOptions>;

/**
 * A profile's photos: add, remove and reorder them, with each one checked as it uploads.
 */
export const CalmLensPhotoEditor = /* @__PURE__ */ createWidgetComponent<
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
