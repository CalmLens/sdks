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
import {
  type CropActions,
  type CropChoice,
  type CropToolsState,
  createCropFrame,
  createCropTools,
  getCropChoices,
  MAX_ZOOM,
} from "./Tools";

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

interface CropControlsOptions extends Pick<CropOptions, "aspectRatio" | "shapes"> {
  image: HTMLImageElement;
  /** The image's size, when what's shown is a smaller copy. */
  natural: Size;
  messages: CalmLensMessages;
  disabled?: boolean;
  onChange?: (crop: ImageCrop) => void;
  /** Shows the buttons as `tools` has them, and what's in the frame in it. */
  onDraw: () => void;
}

export interface CropPanelOptions extends Omit<CropControlsOptions, "onDraw"> {
  icons?: WidgetIcons;
  label?: string;
  /** Buttons beside the one that starts again. */
  actions?: readonly HTMLElement[];
}

/** The image with what is selected of it, for a frame and buttons drawn elsewhere. */
export interface CropControls {
  /** What goes in the frame. */
  readonly contents: HTMLElement[];
  readonly frameEvents: Record<string, (event: any) => void>;
  readonly choices: readonly CropChoice[];
  readonly tools: CropToolsState;
  /** What the buttons do when pressed. */
  readonly actions: CropActions;
  /** Starts again. The button for it also moves the focus, as it goes. */
  reset(): void;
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

export interface CropPanel extends CropControls {
  element: HTMLElement;
}

export const createCropControls = ({
  image,
  natural,
  messages,
  disabled,
  onChange,
  onDraw,
  ...options
}: CropControlsOptions): CropControls => {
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
  // Without the stylesheet too, or the image would resize the frame it is fitted to
  for (const part of [stage, image, selection]) part.style.position = "absolute";

  /** The frame's size, which is none while the app shows no frame. */
  const getRoom = () => {
    const { clientWidth: width = 0, clientHeight: height = 0 } = stage.parentElement ?? {};
    return { width, height };
  };
  /** CSS pixels to one of the image's. */
  const getScale = () => {
    const room = getRoom();
    const width = room.width - 2 * FRAME_PADDING;
    const height = room.height - 2 * FRAME_PADDING;
    // Nothing is laid out yet
    if (width <= 0) return zoom;
    return (
      Math.min(width / size.width, height > 0 ? height / size.height : MAX_FIT, MAX_FIT) * zoom
    );
  };
  /** Keeps an image larger than the frame over it, and any other in its middle. */
  const keepInFrame = (scale: number) => {
    const room = getRoom();
    const keep = (value: number, side: number, length: number) => {
      const half = (length / 2 - FRAME_PADDING) / scale;
      return half * 2 >= side ? side / 2 : clamp(value, half, side - half);
    };
    center = {
      x: keep(center.x, size.width, room.width),
      y: keep(center.y, size.height, room.height),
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
  const resizes =
    typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(() => draw());
  let isStarted = false;
  let watched: HTMLElement | undefined;
  /** Follows the size of the frame, or until there is one, the stage, whose size changes in it. */
  const watchFrame = () => {
    const frame = stage.parentElement;
    const next = frame ?? stage;
    if (!isStarted || next === watched) return;
    if (watched) resizes?.unobserve(watched);
    watched = next;
    resizes?.observe(next);
    if (frame && getComputedStyle(frame).position === "static") frame.style.position = "relative";
  };
  const draw = () => {
    onDraw();
    watchFrame();
    const room = getRoom();
    const scale = getScale();
    keepInFrame(scale);
    const width = size.width * scale;
    const height = size.height * scale;
    Object.assign(stage.style, {
      width: `${width}px`,
      height: `${height}px`,
      left: `${room.width / 2 - center.x * scale}px`,
      top: `${room.height / 2 - center.y * scale}px`,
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

  const reset = () => {
    turn = { quarters: 0, mirrored: false };
    size = natural;
    start(choices[0]!);
  };
  const focus = () => selection.focus({ preventScroll: true });
  const actions: CropActions = {
    choose(index) {
      const next = choices[index]!;
      if (choice !== next) start(next);
    },
    rotate() {
      area = turnCropArea(area, size);
      size = { width: size.height, height: size.width };
      turn = turnClockwise(turn);
      // A ratio is of what is seen, so a turned one no longer has it
      if (choice.ratio && choice.ratio !== 1) area = largestCropArea(size, choice.ratio);
      zoom = 1;
      draw();
    },
    mirror() {
      area = mirrorCropArea(area, size);
      center = { ...center, x: size.width - center.x };
      turn = { ...turn, mirrored: !turn.mirrored };
      draw();
    },
    zoomOut: () => zoomToArea(zoom / ZOOM_STEP),
    zoomIn: () => zoomToArea(zoom * ZOOM_STEP),
    zoomTo: zoomToArea,
    reset() {
      reset();
      // It has just gone from under the focus
      focus();
    },
  };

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
    stage.parentElement?.removeAttribute("data-cl-dragging");
    if (!pointers.size) stopFollowing();
  };
  const stopFollowing = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onEnd);
    window.removeEventListener("pointercancel", onEnd);
  };
  const onPointerDown = (event: PointerEvent) => {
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
    stage.parentElement?.toggleAttribute("data-cl-dragging", Boolean(drag));
  };
  const onWheel = (event: WheelEvent) => {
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
  };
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

  return {
    contents: [stage, dimensions],
    frameEvents: { pointerdown: onPointerDown, wheel: onWheel },
    choices,
    get tools() {
      return { choice: choices.indexOf(choice), zoom, changed: !isUnchanged(), disabled };
    },
    actions,
    reset,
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
      isStarted = true;
      draw();
    },
    stop() {
      isStarted = false;
      watched = undefined;
      resizes?.disconnect();
      stopFollowing();
    },
    focus,
  };
};

/** The image and its buttons in the uploader's, picker's and cropper's own layout. */
export const createCropPanel = ({
  icons,
  label,
  actions: buttons = [],
  ...options
}: CropPanelOptions): CropPanel => {
  const { messages, disabled } = options;
  const controls = createCropControls({ ...options, onDraw: () => show() });
  const { choices, actions } = controls;
  const frame = createCropFrame(pageDraw, controls.contents);
  frame.style.position = "relative";
  frame.addEventListener("pointerdown", controls.frameEvents.pointerdown!);
  frame.addEventListener("wheel", controls.frameEvents.wheel!, { passive: false });

  const tools = createCropTools(pageDraw, {
    choices,
    messages,
    icons,
    resetElsewhere: buttons.length > 0,
  });
  const { choiceButtons, rotate, mirror, zoomOut, slider, zoomIn, reset } = tools;
  for (const [index, button] of choiceButtons.entries())
    button.addEventListener("click", () => actions.choose(index));
  for (const [button, press] of [
    [rotate, actions.rotate],
    [mirror, actions.mirror],
    [zoomOut, actions.zoomOut],
    [zoomIn, actions.zoomIn],
    [reset, actions.reset],
  ] as const)
    button.addEventListener("click", press);
  slider.addEventListener("input", () => actions.zoomTo(Number(slider.value)));
  const show = () => {
    const { choice, zoom, changed } = controls.tools;
    for (const [index, button] of choiceButtons.entries())
      button.setAttribute("aria-pressed", String(index === choice));
    slider.value = String(zoom);
    slider.setAttribute("aria-valuetext", `${Math.round(zoom * 100)}%`);
    zoomOut.disabled = zoom <= 1;
    zoomIn.disabled = zoom >= MAX_ZOOM;
    reset.hidden = !changed;
    for (const control of disabled
      ? [...choiceButtons, rotate, mirror, zoomOut, slider, zoomIn, reset]
      : [])
      control.disabled = true;
  };
  const element = el(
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
      buttons.length > 0 && el("div", { "data-cl-part": "crop-actions" }, [reset, ...buttons]),
    ],
  );
  return Object.assign(controls, { element });
};
