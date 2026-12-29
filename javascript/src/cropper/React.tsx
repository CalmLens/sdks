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
import { cropperPieces } from "./Pieces";

export type CalmLensCropperHandle = Pick<CropperWidget, "getCrop">;
export type CalmLensCropperProps = WidgetProps<CropperOptions>;

/** The cropper with its own layout. */
const StyledCropper = /* @__PURE__ */ createWidgetComponent<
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

/**
 * Chooses what part of an image to keep: drag its corners, pick a shape, zoom, turn and mirror it.
 * `onChange` has the crop, and `cropTransform` makes a CDN transform of it, so the image can be
 * delivered cropped without uploading it again.
 *
 * For a layout of your own, put its pieces inside `CalmLensCropper.Root`.
 */
export const CalmLensCropper = /* @__PURE__ */ Object.assign(StyledCropper, cropperPieces);

export {
  type CropperShapeProps,
  type UseCalmLensCropperResult,
  useCalmLensCropper,
} from "./Pieces";
