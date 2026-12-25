import { el } from "./Dom";
import type { CalmLensMessages } from "./Messages";
import type { CropOptions } from "./UploadController";

/** An area of an image, in its own pixels. */
export interface CropArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

type Size = Pick<CropArea, "width" | "height">;
type Shape = NonNullable<CropOptions["shapes"]>[number];
type Corner = "nw" | "ne" | "sw" | "se";

const CORNERS: readonly Corner[] = ["nw", "ne", "sw", "se"];
/** The most pixels every browser can draw: iOS returns nothing over this. */
const MAX_CANVAS_PIXELS = 16_777_216;
/** How far an arrow key goes, as a part of the image's longer side. */
const KEY_STEP = 0.02;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** The smallest a selection can be on each side, so it can always be picked up again. */
const minimumSide = (image: Size) => Math.max(1, Math.min(image.width, image.height) / 20);

/** The largest area of a ratio in the middle of the image: all of it, without a ratio. */
export const largestCropArea = (image: Size, aspectRatio?: number): CropArea => {
  if (!aspectRatio) return { x: 0, y: 0, width: image.width, height: image.height };
  const width = Math.min(image.width, image.height * aspectRatio);
  const height = width / aspectRatio;
  return { x: (image.width - width) / 2, y: (image.height - height) / 2, width, height };
};

export const moveCropArea = (area: CropArea, image: Size, dx: number, dy: number): CropArea => ({
  ...area,
  x: clamp(area.x + dx, 0, image.width - area.width),
  y: clamp(area.y + dy, 0, image.height - area.height),
});

/** Drags one corner to a point, keeping the opposite corner still and the ratio, if there is one. */
export const resizeCropArea = (
  area: CropArea,
  image: Size,
  corner: Corner,
  point: { x: number; y: number },
  aspectRatio?: number,
): CropArea => {
  const west = corner.endsWith("w");
  const north = corner.startsWith("n");
  const anchorX = west ? area.x + area.width : area.x;
  const anchorY = north ? area.y + area.height : area.y;
  const roomX = west ? anchorX : image.width - anchorX;
  const roomY = north ? anchorY : image.height - anchorY;
  const minimum = minimumSide(image);
  let width = clamp(west ? anchorX - point.x : point.x - anchorX, Math.min(minimum, roomX), roomX);
  let height = clamp(
    north ? anchorY - point.y : point.y - anchorY,
    Math.min(minimum, roomY),
    roomY,
  );
  if (aspectRatio) {
    width = Math.min(Math.max(width, height * aspectRatio), roomX, roomY * aspectRatio);
    height = width / aspectRatio;
  }
  return {
    x: west ? anchorX - width : anchorX,
    y: north ? anchorY - height : anchorY,
    width,
    height,
  };
};

/** Whether the crop step can show a file. Cropping would stop a GIF moving and flatten an SVG. */
export const canCrop = (file: { type: string }): boolean =>
  /^image\/(?!gif|svg)/.test(file.type.toLowerCase());

const loadImage = async (src: string) => {
  const image = el("img", { src, alt: "", draggable: "false", "data-cl-part": "crop-image" });
  try {
    await image.decode();
  } catch {
    // The browser can't show it, such as HEIC outside Safari.
    return undefined;
  }
  return image.naturalWidth && image.naturalHeight ? image : undefined;
};

const cropImage = async (
  image: HTMLImageElement,
  file: File,
  area: CropArea,
  shape: Shape,
  maxDimension?: number,
): Promise<File> => {
  const whole = area.width >= image.naturalWidth - 0.5 && area.height >= image.naturalHeight - 0.5;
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
  context.drawImage(
    image,
    area.x,
    area.y,
    area.width,
    area.height,
    0,
    0,
    canvas.width,
    canvas.height,
  );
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
): Promise<File | undefined> => {
  const src = URL.createObjectURL(file);
  try {
    const image = await loadImage(src);
    if (signal.aborted) return undefined;
    if (!image) return file;
    const size = { width: image.naturalWidth, height: image.naturalHeight };
    const shapes: readonly Shape[] = options.shapes?.length ? options.shapes : ["rectangle"];
    let shape = shapes[0]!;
    const ratio = () => (shape === "circle" ? 1 : options.aspectRatio);
    let area = largestCropArea(size, ratio());

    const selection = el(
      "div",
      { "data-cl-part": "crop-area", role: "group", tabindex: 0, "aria-label": messages.cropArea },
      CORNERS.map((corner) =>
        el("span", { "data-cl-part": "crop-corner", "data-cl-corner": corner }),
      ),
    );
    const dimensions = el("output", { "data-cl-part": "crop-size" });
    const stage = el("div", { "data-cl-part": "crop-stage" }, [image, selection]);
    const draw = () => {
      const percent = (value: number, of: number) => `${(value / of) * 100}%`;
      Object.assign(selection.style, {
        left: percent(area.x, size.width),
        top: percent(area.y, size.height),
        width: percent(area.width, size.width),
        height: percent(area.height, size.height),
      });
      selection.dataset.clShape = shape;
      dimensions.textContent = `${Math.round(area.width)} × ${Math.round(area.height)}`;
    };

    const shapeButtons = shapes.map((name) => {
      const button = el("button", { type: "button", "data-cl-button": "bare" }, [
        name === "circle" ? messages.cropCircle : messages.cropRectangle,
      ]);
      button.addEventListener("click", () => {
        if (shape === name) return;
        shape = name;
        area = largestCropArea(size, ratio());
        press();
        draw();
      });
      return button;
    });
    const press = () => {
      for (const [index, button] of shapeButtons.entries())
        button.setAttribute("aria-pressed", String(shapes[index] === shape));
    };
    const cancel = el("button", { type: "button", "data-cl-button": "outline" }, [
      messages.cropCancel,
    ]);
    const confirm = el("button", { type: "button", "data-cl-button": "primary" }, [
      messages.cropConfirm,
    ]);
    const panel = el(
      "div",
      { "data-cl-part": "crop", role: "group", "aria-label": messages.cropTitle },
      [
        el("div", { "data-cl-part": "crop-frame" }, [stage]),
        el("div", { "data-cl-part": "crop-bar" }, [
          shapes.length > 1 &&
            el(
              "div",
              { "data-cl-part": "crop-shapes", role: "group", "aria-label": messages.cropShape },
              shapeButtons,
            ),
          dimensions,
          el("div", { "data-cl-part": "crop-actions" }, [cancel, confirm]),
        ]),
      ],
    );

    stage.addEventListener("pointerdown", (event) => {
      const target = event.target as HTMLElement;
      if (event.button !== 0 || !selection.contains(target)) return;
      event.preventDefault();
      selection.focus({ preventScroll: true });
      const corner = target.dataset.clCorner as Corner | undefined;
      const from = area;
      const scale = size.width / stage.getBoundingClientRect().width;
      const onMove = (move: PointerEvent) => {
        if (move.pointerId !== event.pointerId) return;
        // By how far the pointer went, so a corner doesn't jump to it.
        const dx = (move.clientX - event.clientX) * scale;
        const dy = (move.clientY - event.clientY) * scale;
        area = corner
          ? resizeCropArea(
              from,
              size,
              corner,
              {
                x: from.x + (corner.endsWith("e") ? from.width : 0) + dx,
                y: from.y + (corner.startsWith("s") ? from.height : 0) + dy,
              },
              ratio(),
            )
          : moveCropArea(from, size, dx, dy);
        draw();
      };
      const onEnd = (end: PointerEvent) => {
        if (end.pointerId !== event.pointerId) return;
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onEnd);
        window.removeEventListener("pointercancel", onEnd);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onEnd);
      window.addEventListener("pointercancel", onEnd);
    });
    selection.addEventListener("keydown", (event) => {
      const step = Math.max(1, Math.max(size.width, size.height) * KEY_STEP);
      const [dx, dy] = {
        ArrowLeft: [-step, 0],
        ArrowRight: [step, 0],
        ArrowUp: [0, -step],
        ArrowDown: [0, step],
      }[event.key] ?? [0, 0];
      if (!dx && !dy) return;
      event.preventDefault();
      if (!event.shiftKey) area = moveCropArea(area, size, dx, dy);
      else {
        const aspectRatio = ratio();
        // With a ratio, either arrow changes both sides.
        const change = aspectRatio ? dx || dy : 0;
        const width = area.width + (aspectRatio ? change : dx);
        const height = aspectRatio ? width / aspectRatio : area.height + dy;
        area = resizeCropArea(
          area,
          size,
          "se",
          { x: area.x + width, y: area.y + height },
          aspectRatio,
        );
      }
      draw();
    });

    press();
    draw();
    const focused = document.activeElement;
    try {
      const confirmed = await new Promise<boolean>((resolve) => {
        signal.addEventListener("abort", () => resolve(false), { once: true });
        cancel.addEventListener("click", () => resolve(false));
        confirm.addEventListener("click", () => resolve(true));
        panel.addEventListener("keydown", (event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          resolve(false);
        });
        root.toggleAttribute("data-cl-cropping", true);
        root.append(panel);
        selection.focus({ preventScroll: true });
        panel.scrollIntoView?.({ block: "nearest" });
      });
      return confirmed && !signal.aborted
        ? await cropImage(image, file, area, shape, options.maxDimensionInPixels)
        : undefined;
    } finally {
      const hadFocus = panel.contains(document.activeElement);
      panel.remove();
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
