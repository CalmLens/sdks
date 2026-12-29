// The cropper's buttons. A server sends the same ones, so nothing moves once the image has loaded.
import type { Child, Draw } from "../Dom";
import type { IconName, WidgetIcons } from "../Icons";
import type { CalmLensMessages } from "../Messages";
import { eventAttributes } from "../TemplateDraw";
import type { CropOptions } from "../UploadController";
import type { Shape, Size } from "./CropArea";

/** Offered when any rectangle will do, as the longer side to the shorter. */
const RATIOS = [
  [1, 1],
  [4, 3],
  [16, 9],
] as const;
export const MAX_ZOOM = 5;

/** What can be selected: a shape, of any proportions unless it has a ratio. */
export interface CropChoice {
  shape: Shape;
  label: string;
  ratio?: number;
}

export const getCropChoices = (
  { shapes, aspectRatio }: Pick<CropOptions, "aspectRatio" | "shapes">,
  messages: CalmLensMessages,
  natural?: Size,
): CropChoice[] =>
  (shapes?.length ? shapes : (["rectangle"] as const)).flatMap((shape): CropChoice[] => {
    if (shape === "circle") return [{ shape, label: messages.cropCircle, ratio: 1 }];
    if (aspectRatio) return [{ shape, label: messages.cropRectangle, ratio: aspectRatio }];
    const isTall = Boolean(natural && natural.height > natural.width);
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

/** What the buttons show. */
export interface CropToolsState {
  /** Which of the choices is selected. */
  choice: number;
  zoom: number;
  /** Whether there's anything to start again from. */
  changed: boolean;
  disabled?: boolean;
}

/** What the buttons do. */
export interface CropActions {
  choose(choice: number): void;
  rotate(): void;
  mirror(): void;
  zoomOut(): void;
  zoomIn(): void;
  zoomTo(zoom: number): void;
  reset(): void;
}

/** What the image is in. */
export const createCropFrame = (
  { el }: Draw,
  contents: Child[],
  attributes: Record<string, string | boolean | undefined> = {},
) => el("div", { "data-cl-part": "crop-frame", ...attributes }, contents);

/** The buttons as they start, with nothing changed, or as `state` has them. */
export const createCropTools = (
  { el, icon }: Draw,
  {
    choices,
    messages,
    icons,
    resetElsewhere,
    state = { choice: 0, zoom: 1, changed: false },
    actions,
  }: {
    choices: readonly CropChoice[];
    messages: CalmLensMessages;
    icons?: WidgetIcons;
    /** The button that starts again goes with the app's own. */
    resetElsewhere?: boolean;
    state?: CropToolsState;
    /** For buttons drawn as templates, which have their handlers in them. */
    actions?: CropActions;
  },
) => {
  const { choice, zoom, changed, disabled } = state;
  const onClick = (click: (() => void) | undefined) => (click ? eventAttributes({ click }) : {});
  const textButton = (
    label: string,
    attributes: Record<string, string | boolean>,
    click?: () => void,
  ) =>
    el(
      "button",
      { type: "button", "data-cl-button": "bare", ...attributes, disabled, ...onClick(click) },
      [label],
    );
  const iconButton = (name: IconName, label: string, click?: () => void, isOff = disabled) =>
    el(
      "button",
      {
        type: "button",
        "data-cl-button": "icon",
        "aria-label": label,
        title: label,
        disabled: isOff,
        ...onClick(click),
      },
      [icon(name, icons)],
    );
  const choiceButtons = choices.map(({ label }, index) =>
    textButton(
      label,
      { "aria-pressed": String(index === choice) },
      actions && (() => actions.choose(index)),
    ),
  );
  const rotate = iconButton("rotate", messages.cropRotate, actions?.rotate);
  const mirror = iconButton("mirror", messages.cropFlip, actions?.mirror);
  const zoomOut = iconButton("zoomOut", messages.zoomOut, actions?.zoomOut, disabled || zoom <= 1);
  const zoomIn = iconButton(
    "zoomIn",
    messages.zoomIn,
    actions?.zoomIn,
    disabled || zoom >= MAX_ZOOM,
  );
  const slider = el("input", {
    type: "range",
    "data-cl-part": "crop-zoom",
    min: 1,
    max: MAX_ZOOM,
    step: 0.01,
    value: zoom,
    "aria-label": messages.cropZoom,
    "aria-valuetext": `${Math.round(zoom * 100)}%`,
    disabled,
    ...eventAttributes(actions && { input: (event) => actions.zoomTo(Number(event.target.value)) }),
  });
  const reset = textButton(messages.cropReset, { hidden: !changed }, actions?.reset);
  const shapes =
    choices.length > 1 &&
    el(
      "div",
      { "data-cl-part": "crop-shapes", role: "group", "aria-label": messages.cropShape },
      choiceButtons,
    );
  const element = el("div", { "data-cl-part": "crop-tools" }, [
    shapes,
    el("div", { "data-cl-part": "crop-adjust" }, [rotate, mirror, zoomOut, slider, zoomIn]),
    !resetElsewhere && reset,
  ]);
  return { element, shapes, choiceButtons, rotate, mirror, zoomOut, slider, zoomIn, reset };
};
