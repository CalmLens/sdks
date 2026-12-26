import {
  CROPPER_OPTION_NAMES,
  type CropperOptions,
  type CropperWidget,
  createCropper,
  renderCropperPreview,
} from "../ui/cropper/Widget";
import { createWidgetComponent } from "../ui/VueWidget";

/**
 * Chooses what part of an image to keep: drag its corners, pick a shape, zoom, turn and mirror it.
 * `onChange` has the crop, and `cropTransform` makes a CDN transform of it, so the image can be
 * delivered cropped without uploading it again.
 */
export const CalmLensCropper = /* @__PURE__ */ createWidgetComponent<
  CropperOptions,
  CropperWidget,
  "getCrop"
>({
  name: "cropper",
  displayName: "CalmLensCropper",
  optionNames: CROPPER_OPTION_NAMES,
  booleans: ["disabled"],
  create: createCropper,
  methods: ["getCrop"],
  provide: ({ messages }) => ({ messages }),
  preview: renderCropperPreview,
});
