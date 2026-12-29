// Draws parts as lit templates, for `Pieces` to put on elements of the app's own. It imports only
// their type, so widgets drawn with `Draw` don't bundle lit-html.
import type { nothing, TemplateResult } from "lit-html";
import type { Draw } from "./Dom";
import { type IconName, iconAttributes, iconPath, type WidgetIcons } from "./Icons";

type Handlers = Record<string, (event: any) => void>;

/** lit's `nothing`. */
const NOTHING = Symbol.for("lit-nothing");
/** Every template drawn so far, as lit draws one again only for the same strings. */
const templates = new Map<string, TemplateStringsArray>();

const template = (
  tag: string,
  attributes: Record<string, unknown>,
  /** The markup around each value inside the element, or none for one that holds nothing. */
  inside: readonly string[],
  children: readonly unknown[],
): TemplateResult => {
  const names = Object.keys(attributes);
  const key = [tag, ...names].join(" ");
  let strings = templates.get(key);
  if (!strings) {
    const text = [`<${tag}`, ...names.map(() => "")];
    for (const [index, name] of names.entries()) text[index] += ` ${name}=`;
    const [first = "", ...rest] = inside;
    text.push(`${text.pop()}>${first}`, ...rest);
    strings = Object.assign(text, { raw: text });
    templates.set(key, strings);
  }
  const values = Object.values(attributes).map((value) =>
    value === undefined || value === false ? NOTHING : value === true ? "" : value,
  );
  return { _$litType$: 1, strings, values: [...values, ...children] } as unknown as TemplateResult;
};

const svg = (attributes: Record<string, unknown>, path: string) =>
  template("svg", attributes, ["<path d=", "></path></svg>"], [path]);

/** Makes a template where a page makes an element. An attribute can also be an event's handler. */
export const templateDraw = {
  el: (
    tag: string,
    { value, ...attributes }: Record<string, unknown> = {},
    children: readonly unknown[] = [],
  ) =>
    tag === "input"
      ? // Last, as a slider keeps its value within the `max` it has by then
        template(tag, { ...attributes, ".value": String(value ?? "") }, [], [])
      : tag === "img"
        ? template(tag, attributes, [], [])
        : template(tag, attributes, ["", `</${tag}>`], [children.map((child) => child || NOTHING)]),
  icon: (name: IconName, icons?: WidgetIcons) =>
    svg(iconAttributes(name, icons), iconPath(name, icons)),
  svg,
} as unknown as Draw;

/** Handlers as a template's attributes, by event. */
export const eventAttributes = (handlers: Handlers = {}): Record<string, string> =>
  Object.fromEntries(
    Object.entries(handlers).map(([type, handler]) => [`@${type}`, handler]),
  ) as unknown as Record<string, string>;

/** A part `templateDraw` made, as the template it is. */
export const asTemplate = (drawn: unknown): TemplateResult | typeof nothing =>
  (drawn || NOTHING) as TemplateResult;
