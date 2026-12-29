import type { FileIconFamily } from "./FileIcons";

/** Path data for the components' 24×24 stroke icons, so every framework draws the same ones. */
export const ICONS = {
  like: "M7 10H3v11h4zm0 10 3 1h7.5a2 2 0 0 0 2-1.6l1.5-8A2 2 0 0 0 19 9h-6l.8-4.1A2.4 2.4 0 0 0 11.5 2L7 10",
  star: "M12 2.75l2.85 5.77 6.37.93-4.61 4.49 1.09 6.34L12 17.28l-5.7 3 1.09-6.34-4.61-4.49 6.37-.93z",
  starFilled:
    "M12 2.75l2.85 5.77 6.37.93-4.61 4.49 1.09 6.34L12 17.28l-5.7 3 1.09-6.34-4.61-4.49 6.37-.93z",
  verified:
    "M12 3l2.2 1.7 2.8-.2 1.3 2.5 2.5 1.3-.2 2.8L22 12l-1.4 2.4.2 2.8-2.5 1.3-1.3 2.5-2.8-.2L12 22l-2.2-1.7-2.8.2-1.3-2.5-2.5-1.3.2-2.8L2 12l1.4-2.4-.2-2.8 2.5-1.3L7 3l2.8.2zM9 12l2 2 4-4",
  spinner: "M21 12a9 9 0 1 1-9-9",
  expand: "m6 9 6 6 6-6",
  attach: "M21 11.5 12.5 20a6 6 0 0 1-8.5-8.5l9-9a4 4 0 0 1 5.7 5.7l-9 9a2 2 0 0 1-2.9-2.8l8.5-8.5",
  video: "M3 7a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM16 10l5-3v10l-5-3",
  image:
    "M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 17l6-6 5 5 3-3 4 4M15 8h.01",
  previousPage: "M15 6l-6 6 6 6",
  nextPage: "M9 6l6 6-6 6",
  zoomIn: "M5 12h14M12 5v14",
  zoomOut: "M5 12h14",
  fitWidth: "M3 5v14M21 5v14M6 12h12M9 9l-3 3 3 3M15 9l3 3-3 3",
  upload: "M12 16V4m0 0L7 9m5-5 5 5M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2",
  remove: "M18 6 6 18M6 6l12 12",
  /** Turns an image. */
  rotate: "M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7",
  add: "M5 12h14M12 5v14",
  /** Marks what something is dragged by. */
  grip: "M8 5a1 1 0 1 0 2 0 1 1 0 1 0-2 0M8 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0M8 19a1 1 0 1 0 2 0 1 1 0 1 0-2 0M14 5a1 1 0 1 0 2 0 1 1 0 1 0-2 0M14 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0M14 19a1 1 0 1 0 2 0 1 1 0 1 0-2 0",
  mirror: "M12 3v18M8 7v10H2.5zM16 7v10h5.5z",
  retry: "M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7",
  unavailable:
    "M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.1A9.8 9.8 0 0 1 12 5c5 0 9 5 10 7a17 17 0 0 1-3.3 4.2M6.6 6.6C4.4 8 2.8 10.4 2 12c1 2 5 7 10 7a9.6 9.6 0 0 0 5.4-1.6",
  folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  camera:
    "M4 8a2 2 0 0 1 2-2h2l1.5-2h5L16 6h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM12 16a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z",
  report: "M5 21V4M5 4h13l-3 4.5 3 4.5H5",
  react:
    "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM8.5 14.5c.9 1.2 2.1 1.8 3.5 1.8s2.6-.6 3.5-1.8M9 9.5h.01M15 9.5h.01",
  play: "M7 4.5v15l12-7.5z",
  pause: "M8 5v14M16 5v14",
  volume: "M11 5 6 9H3v6h3l5 4zM15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13",
  muted: "M11 5 6 9H3v6h3l5 4zM21 9.5l-5 5M16 9.5l5 5",
  captions:
    "M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM10.5 10.2a2 2 0 1 0 0 3.6M17.5 10.2a2 2 0 1 0 0 3.6",
  pip: "M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM12 12h6v4h-6z",
  fullscreen:
    "M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3",
  exitFullscreen:
    "M8 3v3a2 2 0 0 1-2 2H3M16 3v3a2 2 0 0 0 2 2h3M8 21v-3a2 2 0 0 0-2-2H3M16 21v-3a2 2 0 0 1 2-2h3",
  check: "M5 12.5l4.5 4.5L19 7.5",
  more: "M4 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0M11 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0M18 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0",
  success: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM9 12l2 2 4-4",
  warning:
    "M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0ZM12 9v4M12 17h.01",
  error: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 8v4M12 16h.01",
} as const;

export const OUTCOME_ICONS = {
  accepted: "success",
  restricted: "warning",
  rejected: "error",
} as const satisfies Record<"accepted" | "restricted" | "rejected", IconName>;

export type IconName = keyof typeof ICONS;

/** Attributes shared by every icon's `<svg>`. */
export const ICON_ATTRIBUTES = {
  width: "18",
  height: "18",
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  "stroke-width": "2",
  "stroke-linecap": "round",
  "stroke-linejoin": "round",
  "aria-hidden": "true",
} as const;

/** An icon of your own. It takes the text colour around it. */
export interface WidgetIcon {
  /** SVG path data, never HTML. */
  path: string;
  /** The canvas the path is drawn on; defaults to `0 0 24 24`. */
  viewBox?: string;
  /** Fills the path, for an icon that is a solid shape. By default it's drawn as a line. */
  filled?: boolean;
}

/**
 * Your own icons, by name: the path of a line icon drawn on a 24×24 canvas, or a `WidgetIcon` for
 * a solid one or another canvas.
 */
export type WidgetIcons = Readonly<
  Partial<Record<IconName | "file" | `file:${FileIconFamily}`, string | WidgetIcon>>
>;

const ownIcon = (icon: string | WidgetIcon | undefined): WidgetIcon | undefined => {
  const own = typeof icon === "string" ? { path: icon } : icon;
  return own?.path ? own : undefined;
};

export function iconPath(name: IconName, icons?: WidgetIcons): string {
  return ownIcon(icons?.[name])?.path ?? ICONS[name];
}

/** The attributes of the `<svg>` for one of your own icons, or the built-in ones without one. */
export const ownIconAttributes = (icon?: string | WidgetIcon) => {
  const { viewBox = ICON_ATTRIBUTES.viewBox, filled } = ownIcon(icon) ?? {};
  return {
    ...ICON_ATTRIBUTES,
    viewBox,
    ...(filled ? { fill: "currentColor", stroke: "none" } : {}),
  };
};

/** The attributes of the `<svg>` that `iconPath` goes in. */
export const iconAttributes = (name: IconName, icons?: WidgetIcons) =>
  ownIconAttributes(icons?.[name]);

/** Your icon for a type of file, or the one you have for every file. */
export const ownFileIcon = (family: string, icons?: WidgetIcons) => {
  const given = icons?.[`file:${family as FileIconFamily}`] || icons?.file;
  const icon = ownIcon(given);
  return icon && { attributes: ownIconAttributes(icon), path: icon.path };
};

/** Merges icon override maps without invoking property getters. */
export function mergeIcons(base?: WidgetIcons, override?: WidgetIcons): WidgetIcons | undefined {
  if (!base) return override;
  if (!override) return base;
  const result: WidgetIcons = {};
  Object.defineProperties(result, Object.getOwnPropertyDescriptors(base));
  Object.defineProperties(result, Object.getOwnPropertyDescriptors(override));
  return result;
}

/** DOM widgets use the same paths and attributes as server-rendered components. */
export function createIcon(name: IconName, icons?: WidgetIcons) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (const [key, value] of Object.entries(iconAttributes(name, icons)))
    svg.setAttribute(key, value);
  const path = document.createElementNS(svg.namespaceURI, "path");
  path.setAttribute("d", iconPath(name, icons));
  svg.append(path);
  return svg;
}

/** Marks the spinner icon, which turns while it shows. */
export const SPINNER_PART = "spinner";

/** A decorative indicator. The surrounding control or status supplies its accessible name. */
export function createSpinner(icons?: WidgetIcons): SVGSVGElement {
  const spinner = createIcon("spinner", icons);
  spinner.setAttribute("data-cl-part", SPINNER_PART);
  return spinner;
}
