import { type AttachableWidget, createElementWidget } from "../ui/Attach";
import { createWidgetElement } from "../ui/ElementWidget";
import {
  createPhotoEditor,
  PHOTO_EDITOR_OPTION_NAMES,
  type PhotoEditorOptions,
  type PhotoEditorWidget,
  renderPhotoEditorPreview,
} from "../ui/photos/Widget";
import { serverRoot } from "../ui/ServerTheme";

/**
 * `<calmlens-photo-editor>`. A profile's photos: add, remove and reorder them, with each one
 * checked as it uploads. Set its options as properties, or as attributes for text, numbers and
 * switches.
 */
export const CalmLensPhotoEditorElement = /* @__PURE__ */ createWidgetElement<
  PhotoEditorOptions,
  PhotoEditorWidget,
  "openPicker"
>({
  optionNames: PHOTO_EDITOR_OPTION_NAMES,
  attributes: {
    maxPhotos: "number",
    label: "text",
    disabled: "boolean",
    projectId: "text",
    uploaderId: "text",
    token: "text",
    tokenUrl: "text",
    accept: "text",
    maxFileSizeInBytes: "number",
    maxFileSize: "number",
    decisionTimeoutMs: "number",
    baseUrl: "text",
    cdnBaseUrl: "text",
  },
  required: ["photos"],
  create: createPhotoEditor,
  methods: ["openPicker"],
});
export type CalmLensPhotoEditorElement = InstanceType<typeof CalmLensPhotoEditorElement>;

/** The photo editor, for `attach`. */
export const photoEditorWidget: AttachableWidget<PhotoEditorOptions, CalmLensPhotoEditorElement> =
  /* @__PURE__ */ createElementWidget({
    name: "photo-editor",
    element: CalmLensPhotoEditorElement,
    optionNames: PHOTO_EDITOR_OPTION_NAMES,
    preview: renderPhotoEditorPreview,
    root: (options) => serverRoot("photos", options),
  });
