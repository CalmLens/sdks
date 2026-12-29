// Turns what the widgets draw into HTML with no DOM, so a server sends what the browser would show.
// `Markup` stands in for the elements a widget builds itself, and `templateHtml` prints a lit-html
// template. Every value is escaped: only the templates' own markup is trusted.
import type { TemplateResult } from "lit-html";
import type { Draw } from "./Dom";
import { escapeHtml } from "./EscapeHtml";
import { type IconName, iconAttributes, iconPath, type WidgetIcons } from "./Icons";

const VOID_TAGS = new Set(["br", "hr", "img", "input", "source", "track"]);

type Attributes = Record<string, string | number | boolean | null | undefined>;

export const attributesHtml = (attributes: Attributes): string =>
  Object.entries(attributes)
    .map(([name, value]) =>
      value === undefined || value === null || value === false
        ? ""
        : value === true
          ? ` ${name}=""`
          : ` ${name}="${escapeHtml(value)}"`,
    )
    .join("");

/** An element to print: `false` and `undefined` leave an attribute or a child out, as `el` does. */
export class Markup {
  readonly #children: (Markup | string)[] = [];

  constructor(
    readonly tag: string,
    readonly attributes: Attributes = {},
    children: readonly (Markup | string | false | null | undefined)[] = [],
  ) {
    for (const child of children) if (child) this.#children.push(child);
  }

  setAttribute(name: string, value: string): void {
    this.attributes[name] = value;
  }

  append(...children: (Markup | string)[]): void {
    this.#children.push(...children);
  }

  toString(): string {
    const { tag } = this;
    const open = `<${tag}${attributesHtml(this.attributes)}>`;
    if (VOID_TAGS.has(tag)) return open;
    const inner = this.#children
      .map((child) => (typeof child === "string" ? escapeHtml(child) : child.toString()))
      .join("");
    // A parser drops the first line break in these.
    const lead = /^(?:pre|textarea)$/.test(tag) && inner.startsWith("\n") ? "\n" : "";
    return `${open}${lead}${inner}</${tag}>`;
  }
}

/** Makes `Markup` where a page makes elements, so what both draw is written once. */
export const serverDraw = {
  el: (...given: ConstructorParameters<typeof Markup>) => new Markup(...given),
  icon: (name: IconName, icons?: WidgetIcons) =>
    new Markup("svg", iconAttributes(name, icons), [
      new Markup("path", { d: iconPath(name, icons) }),
    ]),
  svg: (attributes: Attributes, path: string) =>
    new Markup("svg", attributes, [new Markup("path", { d: path })]),
} as unknown as Draw;

const NOTHING = Symbol.for("lit-nothing");

/** How a value goes into a template: in its text, or as one of its attributes. */
interface Slot {
  /** The markup before it, without the attribute's name when it's an attribute alone. */
  before: string;
  /** The attribute's name with lit's prefix, or none for text and part of an attribute. */
  name?: string;
  /** Text goes out as it is; this value sits inside a quoted attribute. */
  quoted?: boolean;
}

const slotsByStrings = new WeakMap<TemplateStringsArray, { slots: Slot[]; end: string }>();

const slotsOf = (strings: TemplateStringsArray) => {
  const known = slotsByStrings.get(strings);
  if (known) return known;
  let quote = "";
  let inTag = false;
  const slots: Slot[] = strings.slice(0, -1).map((text) => {
    for (const character of text) {
      if (quote) {
        if (character === quote) quote = "";
      } else if (inTag) {
        if (character === '"' || character === "'") quote = character;
        else if (character === ">") inTag = false;
      } else if (character === "<") inTag = true;
    }
    if (quote) return { before: text, quoted: true };
    const attribute = inTag ? /\s([.?@]?[\w:-]+)=$/.exec(text) : null;
    return attribute
      ? { before: text.slice(0, attribute.index), name: attribute[1] }
      : { before: text };
  });
  const parsed = { slots, end: strings.at(-1) ?? "" };
  slotsByStrings.set(strings, parsed);
  return parsed;
};

const isDirective = (value: unknown): value is { values: readonly unknown[] } =>
  typeof value === "object" && value !== null && "_$litDirective$" in value;

/** What `live` was given, or the templates `repeat` makes. */
export const resolveValue = (value: unknown): unknown => {
  if (!isDirective(value)) return value;
  const { values } = value;
  if (values.length === 1) return values[0];
  const template = values.at(-1) as (item: unknown, index: number) => unknown;
  return Array.from(values[0] as Iterable<unknown>, template);
};

const childHtml = (given: unknown): string => {
  const value = resolveValue(given);
  if (value === null || value === undefined || value === NOTHING) return "";
  if (value instanceof Markup) return value.toString();
  if (Array.isArray(value)) return value.map(childHtml).join("");
  if (typeof value === "object" && "strings" in value) return templateHtml(value as TemplateResult);
  return escapeHtml(String(value));
};

/** Prints a template with the values it has, without its event handlers. */
export const templateHtml = ({ strings, values }: Pick<TemplateResult, "strings" | "values">) => {
  const { slots, end } = slotsOf(strings as TemplateStringsArray);
  let html = "";
  /** A field's value, which HTML has as a `<textarea>`'s text or a `<select>`'s chosen option. */
  let field: string | undefined;
  let choice: string | undefined;
  const add = (text: string) => {
    if (choice !== undefined) {
      const option = `<option value="${choice}"`;
      if (text.includes(option) || text.includes("</select>")) choice = undefined;
      html += text.replace(option, () => `${option} selected`);
      return;
    }
    if (field === undefined) {
      html += text;
      return;
    }
    const tag = html.slice(html.lastIndexOf("<") + 1).match(/^\w+/)?.[0];
    const close = text.indexOf(">");
    if (close === -1) {
      html += text;
      return;
    }
    const value = escapeHtml(field);
    field = undefined;
    const rest = text.slice(close + 1);
    html += text.slice(0, close + 1);
    if (tag === "textarea") html += `${value.startsWith("\n") ? "\n" : ""}${value}${rest}`;
    else {
      choice = value;
      add(rest);
    }
  };
  slots.forEach(({ before, name, quoted }, index) => {
    add(before);
    const value = resolveValue(values[index]);
    if (!name) {
      if (quoted) html += value === NOTHING ? "" : escapeHtml(String(value ?? ""));
      else add(childHtml(value));
      return;
    }
    const attribute = name.replace(/^[.?@]/, "");
    if (name.startsWith("@")) return;
    if (name.startsWith("?")) {
      if (value && value !== NOTHING) html += ` ${attribute}`;
    } else if (name === ".checked") {
      if (value) html += " checked";
    } else if (name.startsWith(".")) {
      if (/<(?:textarea|select)\b[^<]*$/.test(html)) field = String(value ?? "");
      else if (value) html += ` ${attribute}="${escapeHtml(String(value))}"`;
    } else if (value !== NOTHING) html += ` ${attribute}="${escapeHtml(String(value ?? ""))}"`;
  });
  add(end);
  return html;
};
