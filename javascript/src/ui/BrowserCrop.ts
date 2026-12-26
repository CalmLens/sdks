import type { CropArea, CropTurn, Shape } from "./cropper/CropArea";
import { createCropPanel, loadCropImage } from "./cropper/Panel";
import { el } from "./Dom";
import type { WidgetIcons } from "./Icons";
import type { CalmLensMessages } from "./Messages";
import type { CropOptions } from "./UploadController";

/** The most pixels every browser can draw: iOS returns nothing over this. */
const MAX_CANVAS_PIXELS = 16_777_216;

/** Whether the crop step can show a file. Cropping would stop a GIF moving and flatten an SVG. */
export const canCrop = (file: { type: string }): boolean =>
  /^image\/(?!gif|svg)/.test(file.type.toLowerCase());

const cropImage = async (
  image: HTMLImageElement,
  file: File,
  area: CropArea,
  turn: CropTurn,
  shape: Shape,
  maxDimension?: number,
): Promise<File> => {
  const { naturalWidth, naturalHeight } = image;
  const isTurned = turn.quarters !== 0 || turn.mirrored;
  const whole = !isTurned && area.width >= naturalWidth - 0.5 && area.height >= naturalHeight - 0.5;
  const scale = Math.min(
    1,
    maxDimension ? maxDimension / Math.max(area.width, area.height) : 1,
    Math.sqrt(MAX_CANVAS_PIXELS / (area.width * area.height)),
  );
  const tooLarge = Boolean(maxDimension) && Math.max(area.width, area.height) > maxDimension!;
  // Nothing to change, so the file keeps its exact bytes.
  if (whole && !tooLarge && shape === "rectangle") return file;

  const canvas = el("canvas");
  canvas.width = Math.max(1, Math.round(area.width * scale));
  canvas.height = Math.max(1, Math.round(area.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("The browser can't draw the image");
  context.imageSmoothingQuality = "high";
  if (shape === "circle") {
    const { width, height } = canvas;
    context.ellipse(width / 2, height / 2, width / 2, height / 2, 0, 0, 2 * Math.PI);
    context.clip();
  }
  if (isTurned) {
    const isSideways = turn.quarters % 2 === 1;
    // About the middle of the whole turned image, of which only the area is on the canvas
    context.scale(canvas.width / area.width, canvas.height / area.height);
    context.translate(
      (isSideways ? naturalHeight : naturalWidth) / 2 - area.x,
      (isSideways ? naturalWidth : naturalHeight) / 2 - area.y,
    );
    if (turn.mirrored) context.scale(-1, 1);
    context.rotate((turn.quarters * Math.PI) / 2);
    context.drawImage(image, -naturalWidth / 2, -naturalHeight / 2);
  } else {
    const { x, y, width, height } = area;
    context.drawImage(image, x, y, width, height, 0, 0, canvas.width, canvas.height);
  }
  // A browser that can't write a type gives a PNG. A circle's corners are transparent.
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, shape === "circle" ? "image/png" : file.type, 0.92),
  );
  if (!blob) throw new Error("The browser couldn't write the image");
  const name = blob.type === file.type ? file.name : `${file.name.replace(/\.[^.]*$/, "")}.png`;
  return new File([blob], name, { type: blob.type, lastModified: file.lastModified });
};

/**
 * Shows the crop step in place of the uploader's contents, resolving with the cropped file, or
 * `undefined` when it's cancelled. A file the browser can't show is returned as it is.
 */
export const showCropStep = async (
  file: File,
  root: HTMLElement,
  options: CropOptions,
  messages: CalmLensMessages,
  signal: AbortSignal,
  icons?: WidgetIcons,
): Promise<File | undefined> => {
  const src = URL.createObjectURL(file);
  try {
    const image = await loadCropImage(src);
    if (signal.aborted) return undefined;
    if (!image) return file;
    const button = (variant: string, label: string) =>
      el("button", { type: "button", "data-cl-button": variant }, [label]);
    const cancel = button("outline", messages.cropCancel);
    const confirm = button("primary", messages.cropConfirm);
    const panel = createCropPanel({
      image,
      natural: { width: image.naturalWidth, height: image.naturalHeight },
      aspectRatio: options.aspectRatio,
      shapes: options.shapes,
      messages,
      icons,
      actions: [cancel, confirm],
    });
    const { element } = panel;

    const focused = document.activeElement;
    try {
      const confirmed = await new Promise<boolean>((resolve) => {
        signal.addEventListener("abort", () => resolve(false), { once: true });
        cancel.addEventListener("click", () => resolve(false));
        confirm.addEventListener("click", () => resolve(true));
        element.addEventListener("keydown", (event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          resolve(false);
        });
        root.toggleAttribute("data-cl-cropping", true);
        root.append(element);
        panel.start();
        panel.focus();
        element.scrollIntoView?.({ block: "nearest" });
      });
      const { area, turn, shape } = panel.state;
      return confirmed && !signal.aborted
        ? await cropImage(image, file, area, turn, shape, options.maxDimensionInPixels)
        : undefined;
    } finally {
      panel.stop();
      const hadFocus = element.contains(document.activeElement);
      element.remove();
      // A crop that replaced this one is still showing.
      if (!root.querySelector(':scope > [data-cl-part="crop"]'))
        root.removeAttribute("data-cl-cropping");
      if (hadFocus && focused instanceof HTMLElement && focused.isConnected)
        focused.focus({ preventScroll: true });
    }
  } finally {
    URL.revokeObjectURL(src);
  }
};
