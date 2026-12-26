"use client";

import {
  CROPPER_OPTION_NAMES,
  type CropperOptions,
  type CropperWidget,
  createCropper,
  renderCropperPreview,
} from "../ui/cropper/Widget";
import { cropperSheets } from "../ui/ReactStyleSheets";
import { createWidgetComponent, type WidgetProps } from "../ui/ReactWidget";

export type CalmLensCropperHandle = Pick<CropperWidget, "getCrop">;
export type CalmLensCropperProps = WidgetProps<CropperOptions>;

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
  create: createCropper,
  methods: ["getCrop"],
  sheets: cropperSheets,
  provide: ({ messages }) => ({ messages }),
  preview: renderCropperPreview,
});
