import { el } from "./Dom";
import { createIcon, type IconName } from "./Icons";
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
type Handle = "nw" | "ne" | "sw" | "se" | "n" | "e" | "s" | "w";
type Point = { x: number; y: number };

/** The edges first, so a corner is on top where they meet. */
const HANDLES: readonly Handle[] = ["n", "e", "s", "w", "nw", "ne", "sw", "se"];
/** Offered when any rectangle will do, as the longer side to the shorter. */
const RATIOS = [
  [1, 1],
  [4, 3],
  [16, 9],
] as const;
const MAX_ZOOM = 5;
const ZOOM_STEP = 1.25;
/** Room around the image for the handles on its edges. */
const FRAME_PADDING = 20;
/** How far a small image is enlarged to fill the frame. */
const MAX_FIT = 3;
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

/** How an image is turned: by quarter turns clockwise, then mirrored left to right. */
export interface CropTurn {
  quarters: number;
  mirrored: boolean;
}

/** The same area of the image once it's turned a quarter clockwise. */
export const turnCropArea = (area: CropArea, image: Size): CropArea => ({
  x: image.height - area.y - area.height,
  y: area.x,
  width: area.height,
  height: area.width,
});

export const mirrorCropArea = (area: CropArea, image: Size): CropArea => ({
  ...area,
  x: image.width - area.x - area.width,
});

/** A quarter turn clockwise of what is seen, which is the other way round in a mirror. */
export const turnClockwise = ({ quarters, mirrored }: CropTurn): CropTurn => ({
  quarters: (quarters + (mirrored ? 3 : 1)) % 4,
  mirrored,
});

/**
 * Drags a corner to a point, keeping the opposite corner still and the ratio, if there is one. An
 * edge, which has no ratio to keep, only moves itself.
 */
export const resizeCropArea = (
  area: CropArea,
  image: Size,
  handle: Handle,
  point: Point,
  aspectRatio?: number,
): CropArea => {
  const west = handle.endsWith("w");
  const north = handle.startsWith("n");
  const isAcross = west || handle.endsWith("e");
  const isDown = north || handle.startsWith("s");
  const anchorX = west ? area.x + area.width : area.x;
  const anchorY = north ? area.y + area.height : area.y;
  const roomX = west ? anchorX : image.width - anchorX;
  const roomY = north ? anchorY : image.height - anchorY;
  const minimum = minimumSide(image);
  let width = isAcross
    ? clamp(west ? anchorX - point.x : point.x - anchorX, Math.min(minimum, roomX), roomX)
    : area.width;
  let height = isDown
    ? clamp(north ? anchorY - point.y : point.y - anchorY, Math.min(minimum, roomY), roomY)
    : area.height;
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

/** What can be selected: a shape, of any proportions unless it has a ratio. */
interface CropChoice {
  shape: Shape;
  label: string;
  ratio?: number;
}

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
): Promise<File | undefined> => {
  const src = URL.createObjectURL(file);
  try {
    const image = await loadImage(src);
    if (signal.aborted) return undefined;
    if (!image) return file;
    const natural = { width: image.naturalWidth, height: image.naturalHeight };
    const shapes: readonly Shape[] = options.shapes?.length ? options.shapes : ["rectangle"];
    const choices = shapes.flatMap((shape): CropChoice[] => {
      if (shape === "circle") return [{ shape, label: messages.cropCircle, ratio: 1 }];
      if (options.aspectRatio)
        return [{ shape, label: messages.cropRectangle, ratio: options.aspectRatio }];
      const isTall = natural.height > natural.width;
      return [
        { shape, label: messages.cropFree },
        ...RATIOS.map(([long, short]) => ({
          shape,
          label:
            long === short ? messages.cropSquare : isTall ? `${short}:${long}` : `${long}:${short}`,
          ratio: isTall ? short / long : long / short,
        })),
      ];
    });

    // Everything a control changes. Areas and points are in the turned image's own pixels.
    let choice = choices[0]!;
    let turn: CropTurn = { quarters: 0, mirrored: false };
    let size: Size = natural;
    let area = largestCropArea(size, choice.ratio);
    let zoom = 1;
    /** The point in the middle of the frame. */
    let center: Point = { x: size.width / 2, y: size.height / 2 };

    const selection = el(
      "div",
      { "data-cl-part": "crop-area", role: "group", tabindex: 0, "aria-label": messages.cropArea },
      HANDLES.map((handle) =>
        el("span", { "data-cl-part": "crop-handle", "data-cl-handle": handle }),
      ),
    );
    const dimensions = el("output", { "data-cl-part": "crop-size" });
    const stage = el("div", { "data-cl-part": "crop-stage" }, [image, selection]);
    const frame = el("div", { "data-cl-part": "crop-frame" }, [stage, dimensions]);
    // Without the stylesheet too, or the image would resize the frame it is fitted to
    frame.style.position = "relative";
    for (const part of [stage, image, selection]) part.style.position = "absolute";

    /** CSS pixels to one of the image's. */
    const getScale = () => {
      const width = frame.clientWidth - 2 * FRAME_PADDING;
      const height = frame.clientHeight - 2 * FRAME_PADDING;
      // Nothing is laid out yet
      if (width <= 0) return zoom;
      return (
        Math.min(width / size.width, height > 0 ? height / size.height : MAX_FIT, MAX_FIT) * zoom
      );
    };
    /** Keeps an image larger than the frame over it, and any other in its middle. */
    const keepInFrame = (scale: number) => {
      const keep = (value: number, side: number, room: number) => {
        const half = (room / 2 - FRAME_PADDING) / scale;
        return half * 2 >= side ? side / 2 : clamp(value, half, side - half);
      };
      center = {
        x: keep(center.x, size.width, frame.clientWidth),
        y: keep(center.y, size.height, frame.clientHeight),
      };
    };
    const isUnchanged = () => {
      const start = largestCropArea(natural, choices[0]!.ratio);
      return (
        choice === choices[0] &&
        !turn.quarters &&
        !turn.mirrored &&
        zoom === 1 &&
        (["x", "y", "width", "height"] as const).every(
          (key) => Math.abs(area[key] - start[key]) < 0.5,
        )
      );
    };
    const draw = () => {
      const scale = getScale();
      keepInFrame(scale);
      const width = size.width * scale;
      const height = size.height * scale;
      Object.assign(stage.style, {
        width: `${width}px`,
        height: `${height}px`,
        left: `${frame.clientWidth / 2 - center.x * scale}px`,
        top: `${frame.clientHeight / 2 - center.y * scale}px`,
      });
      const isSideways = turn.quarters % 2 === 1;
      Object.assign(image.style, {
        width: `${isSideways ? height : width}px`,
        height: `${isSideways ? width : height}px`,
        transform: `translate(-50%, -50%) scaleX(${turn.mirrored ? -1 : 1}) rotate(${turn.quarters * 90}deg)`,
      });
      const percent = (value: number, of: number) => `${(value / of) * 100}%`;
      Object.assign(selection.style, {
        left: percent(area.x, size.width),
        top: percent(area.y, size.height),
        width: percent(area.width, size.width),
        height: percent(area.height, size.height),
      });
      selection.dataset.clShape = choice.shape;
      selection.toggleAttribute("data-cl-ratio", Boolean(choice.ratio));
      dimensions.textContent = `${Math.round(area.width)} × ${Math.round(area.height)}`;
      for (const [index, button] of choiceButtons.entries())
        button.setAttribute("aria-pressed", String(choices[index] === choice));
      slider.value = String(zoom);
      slider.setAttribute("aria-valuetext", `${Math.round(zoom * 100)}%`);
      zoomOut.disabled = zoom <= 1;
      zoomIn.disabled = zoom >= MAX_ZOOM;
      reset.hidden = isUnchanged();
    };
    /** Zooms with one point of the image staying where it is in the frame. */
    const zoomTo = (next: number, about: Point) => {
      const before = getScale();
      zoom = clamp(next, 1, MAX_ZOOM);
      const ratio = before / getScale();
      center = {
        x: about.x + (center.x - about.x) * ratio,
        y: about.y + (center.y - about.y) * ratio,
      };
      draw();
    };
    const middleOfArea = () => ({ x: area.x + area.width / 2, y: area.y + area.height / 2 });
    /** Zooms into what is selected. */
    const zoomToArea = (next: number) => {
      center = middleOfArea();
      zoomTo(next, center);
    };
    const start = (next: CropChoice) => {
      choice = next;
      area = largestCropArea(size, next.ratio);
      zoom = 1;
      draw();
    };

    const textButton = (variant: string, label: string, onClick?: () => void) => {
      const button = el("button", { type: "button", "data-cl-button": variant }, [label]);
      if (onClick) button.addEventListener("click", onClick);
      return button;
    };
    const iconButton = (icon: IconName, label: string, onClick: () => void) => {
      const button = el(
        "button",
        { type: "button", "data-cl-button": "icon", "aria-label": label, title: label },
        [createIcon(icon)],
      );
      button.addEventListener("click", onClick);
      return button;
    };
    const choiceButtons = choices.map((next) =>
      textButton("bare", next.label, () => {
        if (choice !== next) start(next);
      }),
    );
    const rotate = iconButton("retry", messages.cropRotate, () => {
      area = turnCropArea(area, size);
      size = { width: size.height, height: size.width };
      turn = turnClockwise(turn);
      // A ratio is of what is seen, so a turned one no longer has it
      if (choice.ratio && choice.ratio !== 1) area = largestCropArea(size, choice.ratio);
      zoom = 1;
      draw();
    });
    const mirror = iconButton("mirror", messages.cropFlip, () => {
      area = mirrorCropArea(area, size);
      center = { ...center, x: size.width - center.x };
      turn = { ...turn, mirrored: !turn.mirrored };
      draw();
    });
    const zoomOut = iconButton("zoomOut", messages.zoomOut, () => zoomToArea(zoom / ZOOM_STEP));
    const zoomIn = iconButton("zoomIn", messages.zoomIn, () => zoomToArea(zoom * ZOOM_STEP));
    const slider = el("input", {
      type: "range",
      "data-cl-part": "crop-zoom",
      min: 1,
      max: MAX_ZOOM,
      step: 0.01,
      "aria-label": messages.cropZoom,
    });
    slider.addEventListener("input", () => zoomToArea(Number(slider.value)));
    const reset = textButton("bare", messages.cropReset, () => {
      turn = { quarters: 0, mirrored: false };
      size = natural;
      start(choices[0]!);
      // It has just gone from under the focus
      selection.focus({ preventScroll: true });
    });
    const cancel = textButton("outline", messages.cropCancel);
    const confirm = textButton("primary", messages.cropConfirm);
    const panel = el(
      "div",
      { "data-cl-part": "crop", role: "group", "aria-label": messages.cropTitle },
      [
        frame,
        el("div", { "data-cl-part": "crop-tools" }, [
          choices.length > 1 &&
            el(
              "div",
              { "data-cl-part": "crop-shapes", role: "group", "aria-label": messages.cropShape },
              choiceButtons,
            ),
          el("div", { "data-cl-part": "crop-adjust" }, [rotate, mirror, zoomOut, slider, zoomIn]),
        ]),
        el("div", { "data-cl-part": "crop-actions" }, [reset, cancel, confirm]),
      ],
    );

    const pointAt = ({ clientX, clientY }: { clientX: number; clientY: number }): Point => {
      const { left, top } = stage.getBoundingClientRect();
      const scale = getScale();
      return { x: (clientX - left) / scale, y: (clientY - top) / scale };
    };
    /** Where each finger or the mouse is, in CSS pixels. */
    const pointers = new Map<number, { clientX: number; clientY: number }>();
    /** What dragging does, by how far it has gone from where it began. */
    let drag: ((dx: number, dy: number) => void) | undefined;
    let from = { clientX: 0, clientY: 0 };
    let pinch: { distance: number; zoom: number; about: Point } | undefined;
    const readPinch = () => {
      const [first, second] = [...pointers.values()];
      return {
        distance: Math.max(
          1,
          Math.hypot(second!.clientX - first!.clientX, second!.clientY - first!.clientY),
        ),
        middle: {
          clientX: (first!.clientX + second!.clientX) / 2,
          clientY: (first!.clientY + second!.clientY) / 2,
        },
      };
    };
    const onMove = (event: PointerEvent) => {
      if (!pointers.has(event.pointerId)) return;
      pointers.set(event.pointerId, event);
      if (pinch) {
        const { distance, middle } = readPinch();
        zoomTo((pinch.zoom * distance) / pinch.distance, pinch.about);
        // The fingers can move together too
        const now = pointAt(middle);
        center = { x: center.x + pinch.about.x - now.x, y: center.y + pinch.about.y - now.y };
        draw();
      } else drag?.(event.clientX - from.clientX, event.clientY - from.clientY);
    };
    const onEnd = (event: PointerEvent) => {
      if (!pointers.delete(event.pointerId)) return;
      pinch = undefined;
      drag = undefined;
      frame.removeAttribute("data-cl-dragging");
      if (!pointers.size) stopFollowing();
    };
    const stopFollowing = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
    };
    frame.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || pointers.size > 1) return;
      event.preventDefault();
      selection.focus({ preventScroll: true });
      if (!pointers.size) {
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onEnd);
        window.addEventListener("pointercancel", onEnd);
      }
      pointers.set(event.pointerId, event);
      if (pointers.size === 2) {
        const { distance, middle } = readPinch();
        drag = undefined;
        pinch = { distance, zoom, about: pointAt(middle) };
        return;
      }
      const target = event.target as HTMLElement;
      const handle = target.dataset.clHandle as Handle | undefined;
      const scale = getScale();
      const began = area;
      const beganAt = center;
      from = event;
      const canMove = began.width < size.width - 0.5 || began.height < size.height - 0.5;
      if (handle) {
        drag = (dx, dy) => {
          // By how far the pointer went, so a corner doesn't jump to it.
          const point = {
            x: began.x + (handle.endsWith("e") ? began.width : 0) + dx / scale,
            y: began.y + (handle.startsWith("s") ? began.height : 0) + dy / scale,
          };
          area = resizeCropArea(began, size, handle, point, choice.ratio);
          draw();
        };
      } else if (selection.contains(target) && canMove) {
        drag = (dx, dy) => {
          area = moveCropArea(began, size, dx / scale, dy / scale);
          draw();
        };
      } else if (zoom > 1) {
        drag = (dx, dy) => {
          center = { x: beganAt.x - dx / scale, y: beganAt.y - dy / scale };
          draw();
        };
      }
      frame.toggleAttribute("data-cl-dragging", Boolean(drag));
    });
    frame.addEventListener(
      "wheel",
      (event) => {
        // A trackpad's pinch is a wheel with Control. Otherwise the page scrolls, unless zoomed in.
        if (event.ctrlKey || event.metaKey) {
          event.preventDefault();
          zoomTo(zoom * Math.exp(-event.deltaY / 200), pointAt(event));
        } else if (zoom > 1) {
          event.preventDefault();
          const scale = getScale();
          center = { x: center.x + event.deltaX / scale, y: center.y + event.deltaY / scale };
          draw();
        }
      },
      { passive: false },
    );
    selection.addEventListener("keydown", (event) => {
      const step = Math.max(1, (Math.max(size.width, size.height) * KEY_STEP) / zoom);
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
        const aspectRatio = choice.ratio;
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
      if (zoom > 1) center = middleOfArea();
      draw();
    });
    const resizes =
      typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(() => draw());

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
        draw();
        resizes?.observe(frame);
        selection.focus({ preventScroll: true });
        panel.scrollIntoView?.({ block: "nearest" });
      });
      return confirmed && !signal.aborted
        ? await cropImage(image, file, area, turn, choice.shape, options.maxDimensionInPixels)
        : undefined;
    } finally {
      resizes?.disconnect();
      stopFollowing();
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
