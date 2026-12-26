import {
  createPhotoEditor,
  PHOTO_EDITOR_OPTION_NAMES,
  type PhotoEditorOptions,
  type PhotoEditorWidget,
  renderPhotoEditorPreview,
} from "../ui/photos/Widget";
import { withUploadDefaults } from "../ui/UploadDefaults";
import { createWidgetComponent } from "../ui/VueWidget";

/**
 * A profile's photos: add, remove and reorder them, with each one checked as it uploads.
 */
export const CalmLensPhotoEditor = /* @__PURE__ */ createWidgetComponent<
  PhotoEditorOptions,
  PhotoEditorWidget,
  "openPicker"
>({
  name: "photos",
  displayName: "CalmLensPhotoEditor",
  optionNames: PHOTO_EDITOR_OPTION_NAMES,
  booleans: ["disabled"],
  create: createPhotoEditor,
  methods: ["openPicker"],
  provide: withUploadDefaults,
  preview: renderPhotoEditorPreview,
});
