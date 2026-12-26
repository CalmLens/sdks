import { createIcon } from "./Icons";

export type Child = Node | string | false | null | undefined;

/** Creates an element with attributes (`false` and `undefined` leave one out) and children. */
export const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Record<string, string | number | boolean | undefined> = {},
  children: Child[] = [],
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined || value === false) continue;
    // A content security policy can refuse the attribute, though not the property.
    if (name === "style") node.style.cssText = String(value);
    else node.setAttribute(name, value === true ? "" : String(value));
  }
  for (const child of children) if (child) node.append(child);
  return node;
};

/** An `<svg>` with one path. */
const svg = (attributes: Record<string, string | number>, path: string): SVGSVGElement => {
  const node = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  const line = document.createElementNS(node.namespaceURI, "path");
  line.setAttribute("d", path);
  node.append(line);
  return node;
};

/** What makes a widget's parts: `pageDraw` in the browser, `serverDraw` where there's only HTML. */
export interface Draw {
  el: typeof el;
  icon: typeof createIcon;
  svg: typeof svg;
}

export const pageDraw: Draw = { el, icon: createIcon, svg };
