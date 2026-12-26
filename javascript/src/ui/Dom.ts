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

/** What makes a widget's parts: `pageDraw` in the browser, `serverDraw` where there's only HTML. */
export interface Draw {
  el: typeof el;
  icon: typeof createIcon;
}

export const pageDraw: Draw = { el, icon: createIcon };
