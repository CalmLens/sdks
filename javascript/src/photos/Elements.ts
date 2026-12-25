import type { CustomElementAttributes } from "../ui/ElementUtils";
import { createWidgetElement } from "../ui/ElementWidget";
import {
  createPhotoEditor,
  PHOTO_EDITOR_OPTION_NAMES,
  type PhotoEditorOptions,
  type PhotoEditorWidget,
} from "../ui/photos/Widget";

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

if (typeof customElements !== "undefined" && !customElements.get("calmlens-photo-editor"))
  customElements.define("calmlens-photo-editor", CalmLensPhotoEditorElement);

declare global {
  interface HTMLElementTagNameMap {
    "calmlens-photo-editor": CalmLensPhotoEditorElement;
  }
  namespace JSX {
    interface IntrinsicElements {
      "calmlens-photo-editor": CustomElementAttributes<Partial<PhotoEditorOptions>>;
    }
  }
}
