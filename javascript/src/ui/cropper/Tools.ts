// The cropper's buttons. A server sends the same ones, so nothing moves once the image has loaded.
import type { Draw } from "../Dom";
import type { IconName, WidgetIcons } from "../Icons";
import type { CalmLensMessages } from "../Messages";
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

/** The buttons as they start, with nothing changed. */
export const createCropTools = (
  { el, icon }: Draw,
  {
    choices,
    messages,
    icons,
    resetElsewhere,
  }: {
    choices: readonly CropChoice[];
    messages: CalmLensMessages;
    icons?: WidgetIcons;
    /** The button that starts again goes with the app's own. */
    resetElsewhere?: boolean;
  },
) => {
  const textButton = (label: string, attributes: Record<string, string | boolean>) =>
    el("button", { type: "button", "data-cl-button": "bare", ...attributes }, [label]);
  const iconButton = (name: IconName, label: string, disabled = false) =>
    el(
      "button",
      { type: "button", "data-cl-button": "icon", "aria-label": label, title: label, disabled },
      [icon(name, icons)],
    );
  const choiceButtons = choices.map(({ label }, index) =>
    textButton(label, { "aria-pressed": String(index === 0) }),
  );
  const rotate = iconButton("rotate", messages.cropRotate);
  const mirror = iconButton("mirror", messages.cropFlip);
  const zoomOut = iconButton("zoomOut", messages.zoomOut, true);
  const zoomIn = iconButton("zoomIn", messages.zoomIn);
  const slider = el("input", {
    type: "range",
    "data-cl-part": "crop-zoom",
    min: 1,
    max: MAX_ZOOM,
    step: 0.01,
    value: 1,
    "aria-label": messages.cropZoom,
    "aria-valuetext": "100%",
  });
  const reset = textButton(messages.cropReset, { hidden: true });
  const element = el("div", { "data-cl-part": "crop-tools" }, [
    choices.length > 1 &&
      el(
        "div",
        { "data-cl-part": "crop-shapes", role: "group", "aria-label": messages.cropShape },
        choiceButtons,
      ),
    el("div", { "data-cl-part": "crop-adjust" }, [rotate, mirror, zoomOut, slider, zoomIn]),
    !resetElsewhere && reset,
  ]);
  return { element, choiceButtons, rotate, mirror, zoomOut, slider, zoomIn, reset };
};
