// The controls that choose what part of an image to keep: the uploader's crop step and
// `CalmLensCropper` both show these.

import { el, pageDraw } from "../Dom";
import type { WidgetIcons } from "../Icons";
import type { CalmLensMessages } from "../Messages";
import type { CropOptions } from "../UploadController";
import {
  type CropArea,
  type CropTurn,
  clamp,
  fromImageCrop,
  type Handle,
  type ImageCrop,
  largestCropArea,
  mirrorCropArea,
  moveCropArea,
  type Point,
  resizeCropArea,
  type Shape,
  type Size,
  toImageCrop,
  turnClockwise,
  turnCropArea,
} from "./CropArea";
import { type CropChoice, createCropTools, getCropChoices, MAX_ZOOM } from "./Tools";

/** The edges first, so a corner is on top where they meet. */
const HANDLES: readonly Handle[] = ["n", "e", "s", "w", "nw", "ne", "sw", "se"];
const ZOOM_STEP = 1.25;
/** Room around the image for the handles on its edges. */
const FRAME_PADDING = 20;
/** How far a small image is enlarged to fill the frame. */
const MAX_FIT = 3;
/** How far an arrow key goes, as a part of the image's longer side. */
const KEY_STEP = 0.02;

const isNear = (a: number, b: number) => Math.abs(a / b - 1) < 0.01;

export const loadCropImage = async (src: string): Promise<HTMLImageElement | undefined> => {
  const image = el("img", { src, alt: "", draggable: "false", "data-cl-part": "crop-image" });
  try {
    await image.decode();
  } catch {
    // The browser can't show it, such as HEIC outside Safari.
    return undefined;
  }
  return image.naturalWidth && image.naturalHeight ? image : undefined;
};

export interface CropPanelOptions extends Pick<CropOptions, "aspectRatio" | "shapes"> {
  image: HTMLImageElement;
  /** The image's size, when what's shown is a smaller copy. */
  natural: Size;
  messages: CalmLensMessages;
  icons?: WidgetIcons;
  label?: string;
  disabled?: boolean;
  /** Buttons beside the one that starts again. */
  actions?: readonly HTMLElement[];
  onChange?: (crop: ImageCrop) => void;
}

export interface CropPanel {
  element: HTMLElement;
  /** What is selected, in the turned image's own pixels. */
  readonly state: { area: CropArea; turn: CropTurn; shape: Shape };
  readonly crop: ImageCrop;
  /** Selects a crop, or all there is without one, and doesn't report it. */
  set(crop?: ImageCrop): void;
  /** Draws it, now that it's on the page. */
  start(): void;
  stop(): void;
  focus(): void;
}

export const createCropPanel = ({
  image,
  natural,
  messages,
  icons,
  label,
  disabled,
  actions = [],
  onChange,
  ...options
}: CropPanelOptions): CropPanel => {
  const choices = getCropChoices(options, messages, natural);

  let reported = "";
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
    {
      "data-cl-part": "crop-area",
      role: "group",
      tabindex: disabled ? undefined : 0,
      "aria-label": messages.cropArea,
    },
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
    for (const control of disabled
      ? [...choiceButtons, rotate, mirror, zoomOut, slider, zoomIn, reset]
      : [])
      control.disabled = true;
    const crop = toImageCrop(area, natural, turn, choice.shape);
    const key = JSON.stringify(crop);
    if (reported && key !== reported) onChange?.(crop);
    reported = key;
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

  const tools = createCropTools(pageDraw, {
    choices,
    messages,
    icons,
    resetElsewhere: actions.length > 0,
  });
  const { choiceButtons, rotate, mirror, zoomOut, slider, zoomIn, reset } = tools;
  for (const [index, button] of choiceButtons.entries())
    button.addEventListener("click", () => {
      const next = choices[index]!;
      if (choice !== next) start(next);
    });
  rotate.addEventListener("click", () => {
    area = turnCropArea(area, size);
    size = { width: size.height, height: size.width };
    turn = turnClockwise(turn);
    // A ratio is of what is seen, so a turned one no longer has it
    if (choice.ratio && choice.ratio !== 1) area = largestCropArea(size, choice.ratio);
    zoom = 1;
    draw();
  });
  mirror.addEventListener("click", () => {
    area = mirrorCropArea(area, size);
    center = { ...center, x: size.width - center.x };
    turn = { ...turn, mirrored: !turn.mirrored };
    draw();
  });
  zoomOut.addEventListener("click", () => zoomToArea(zoom / ZOOM_STEP));
  zoomIn.addEventListener("click", () => zoomToArea(zoom * ZOOM_STEP));
  slider.addEventListener("input", () => zoomToArea(Number(slider.value)));
  reset.addEventListener("click", () => {
    turn = { quarters: 0, mirrored: false };
    size = natural;
    start(choices[0]!);
    // It has just gone from under the focus
    selection.focus({ preventScroll: true });
  });
  const panel = el(
    "div",
    {
      "data-cl-part": "crop",
      "data-cl-disabled": disabled,
      role: "group",
      "aria-label": label || messages.cropTitle,
    },
    [
      frame,
      tools.element,
      actions.length > 0 && el("div", { "data-cl-part": "crop-actions" }, [reset, ...actions]),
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
    if (disabled || event.button !== 0 || pointers.size > 1) return;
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

  return {
    element: panel,
    get state() {
      return { area, turn, shape: choice.shape };
    },
    get crop() {
      return toImageCrop(area, natural, turn, choice.shape);
    },
    set(crop) {
      reported = "";
      if (crop) {
        const chosen = fromImageCrop(crop, natural);
        ({ area, turn, size } = chosen);
        const ratio = area.width / area.height;
        const fits = (next: CropChoice) =>
          next.shape === (crop.shape ?? "rectangle") && (!next.ratio || isNear(next.ratio, ratio));
        // The one that's chosen stays, when it can.
        choice = fits(choice) ? choice : (choices.find(fits) ?? choices[0]!);
      } else {
        turn = { quarters: 0, mirrored: false };
        size = natural;
        choice = choices[0]!;
        area = largestCropArea(size, choice.ratio);
      }
      zoom = 1;
      draw();
    },
    start() {
      draw();
      resizes?.observe(frame);
    },
    stop() {
      resizes?.disconnect();
      stopFollowing();
    },
    focus: () => selection.focus({ preventScroll: true }),
  };
};
