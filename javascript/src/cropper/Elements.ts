import { type AttachableWidget, createElementWidget } from "../ui/Attach";
import {
  CROPPER_OPTION_NAMES,
  type CropperOptions,
  type CropperWidget,
  createCropper,
  renderCropperPreview,
} from "../ui/cropper/Widget";
import { createWidgetElement } from "../ui/ElementWidget";
import { serverRoot } from "../ui/ServerTheme";

/**
 * `<calmlens-cropper>`. Chooses what part of an image to keep: drag its corners, pick a shape, zoom, turn and mirror it.
 * `onChange` has the crop, and `cropTransform` makes a CDN transform of it, so the image can be
 * delivered cropped without uploading it again.
 * Set its options as properties, or as attributes for text, numbers and switches.
 */
export const CalmLensCropperElement = /* @__PURE__ */ createWidgetElement<
  CropperOptions,
  CropperWidget,
  "getCrop"
>({
  optionNames: CROPPER_OPTION_NAMES,
  attributes: { src: "text", aspectRatio: "number", label: "text", disabled: "boolean" },
  required: ["src"],
  create: createCropper,
  methods: ["getCrop"],
});
export type CalmLensCropperElement = InstanceType<typeof CalmLensCropperElement>;

/** The cropper, for `attach`. */
export const cropperWidget: AttachableWidget<CropperOptions, CalmLensCropperElement> =
  /* @__PURE__ */ createElementWidget({
    name: "cropper",
    element: CalmLensCropperElement,
    optionNames: CROPPER_OPTION_NAMES,
    preview: renderCropperPreview,
    root: (options) => serverRoot("cropper", options),
  });
