"use client";

// The cropper's pieces, for a layout of your own: `CalmLensCropper.Root` and what goes in it.
import {
  CROPPER_OPTION_NAMES,
  type CropperOptions,
  type CropperWidget,
  type CropperWidgetState,
  type CropShapeChoice,
  createCropper,
  cropperPieces as preview,
} from "../ui/cropper/Widget";
import { createWidgetPieces } from "../ui/ReactPieces";
import { cropperSheets } from "../ui/ReactStyleSheets";

export interface CropperShapeProps {
  /** The choice it's for. Inside `Shapes` that draws each one itself, it's that one. */
  choice?: CropShapeChoice;
}

type CropperAction = "setShape" | "rotate" | "flip" | "setZoom" | "reset";

export type UseCalmLensCropperResult = CropperWidgetState & Pick<CropperWidget, CropperAction>;

const created = /* @__PURE__ */ (() => {
  const { Root, piece, list, useWidget } = createWidgetPieces<
    CropperOptions,
    CropperWidgetState,
    CropperWidget,
    CropperAction
  >({
    name: "cropper",
    component: "CalmLensCropper",
    optionNames: CROPPER_OPTION_NAMES,
    create: createCropper,
    preview,
    sheets: cropperSheets,
    provide: ({ messages }) => ({ messages }),
    actions: ["setShape", "rotate", "flip", "setZoom", "reset"],
  });
  return {
    useWidget,
    pieces: {
      /** Runs the cropper. It takes every option `CalmLensCropper` does, and your layout. */
      Root,
      /** The image, with the area to keep. Give it the height you want. */
      Frame: piece("frame", "Frame", "div"),
      /**
       * The shapes and proportions to choose from, when there's more than one. Its child can be a
       * function that draws each one with `Shape`.
       */
      Shapes: list<"div", CropShapeChoice>("shapes", "Shapes", "div", {
        item: "choice",
        items: ({ shapes }) => shapes,
        idOf: ({ id }) => id,
      }),
      Shape: piece<"button", CropperShapeProps>("shape", "Shape", "button", {
        own: ["choice"],
        keyOf: ({ choice }) => {
          if (!choice)
            throw new Error("[calmlens] CalmLensCropper.Shape needs a choice, or Shapes around it");
          return choice;
        },
      }),
      Rotate: piece("rotate", "Rotate", "button"),
      Flip: piece("flip", "Flip", "button"),
      ZoomOut: piece("zoom-out", "ZoomOut", "button"),
      /** A slider. */
      Zoom: piece("zoom", "Zoom", "input"),
      ZoomIn: piece("zoom-in", "ZoomIn", "button"),
      /** Goes back to the whole image, once something has changed. */
      Reset: piece("reset", "Reset", "button"),
      /** That the image can't be shown. */
      Error: piece("error", "Error", "p"),
    },
  };
})();

export const cropperPieces = /* @__PURE__ */ (() => created.pieces)();

/**
 * What the cropper around it shows, and what can be done with it, for elements of your own. Use it
 * inside `CalmLensCropper.Root`.
 */
export const useCalmLensCropper = (): UseCalmLensCropperResult =>
  created.useWidget("useCalmLensCropper");
