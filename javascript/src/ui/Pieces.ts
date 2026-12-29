// Lets an app lay a widget out itself. A widget draws each of its parts as a template with one
// element around it; a piece puts that element's attributes, events and contents on an element the
// app made, so the app's own markup and the widget's ready-made layout come from the same templates.
import { nothing, render, type TemplateResult } from "lit-html";
import { resolveValue, templateHtml } from "./ServerHtml";

type Template = TemplateResult | typeof nothing;

/** Draws a widget's part by name. `key` says which, for a part there are several of. */
export type PieceTemplates = (name: string, key?: unknown) => Template;

interface RootAttribute {
  /** With lit's prefix: `@` for an event, `?` for one that's there or not, `.` for a property. */
  name: string;
  /** Its text around the template's values, or none for a value on its own. */
  text?: readonly string[];
  /** Its first value's index, when it has any. */
  from: number;
  count: number;
}

interface Root {
  attributes: readonly RootAttribute[];
  /** The template's strings inside the element, and the index of their first value. */
  strings?: TemplateStringsArray;
  from: number;
}

/** With nothing inside, or a `<textarea>`, whose text is its value. */
const VOID = /^(?:br|hr|img|input|source|textarea|track)$/;
/** Stands for a value while a template's text is read. */
const VALUE = "\0";
const roots = new WeakMap<TemplateStringsArray, Root>();

/** Splits a template at the opening tag of the element around it. */
const rootOf = (strings: TemplateStringsArray): Root => {
  const known = roots.get(strings);
  if (known) return known;
  const joined = strings.join(VALUE);
  const open = /^\s*<([a-z][a-z0-9-]*)/.exec(joined);
  if (!open) throw new Error("[calmlens] A piece needs one element around it");
  let end = open[0].length;
  for (let quote = ""; quote || joined[end] !== ">"; end++) {
    const character = joined[end];
    if (character === undefined) throw new Error("[calmlens] A piece's element isn't closed");
    if (quote) quote = character === quote ? "" : quote;
    else if (character === '"' || character === "'") quote = character;
  }
  const attributes: RootAttribute[] = [];
  let used = 0;
  const pattern = /([.?@]?[^\s=/"'>]+)(?:=(?:"([^"]*)"|'([^']*)'|(\S+)))?/g;
  for (const [, name, double, single, bare] of joined
    .slice(open[0].length, end)
    .matchAll(pattern)) {
    const text = (double ?? single ?? bare ?? "").split(VALUE);
    const count = text.length - 1;
    attributes.push({ name: name!, text: bare === VALUE ? undefined : text, from: used, count });
    used += count;
  }
  let inside: TemplateStringsArray | undefined;
  if (!VOID.test(open[1]!)) {
    const parts = joined.slice(end + 1).split(VALUE);
    parts.push(parts.pop()!.replace(/<\/[a-z][a-z0-9-]*>\s*$/, ""));
    inside = Object.assign(parts, { raw: parts }) as unknown as TemplateStringsArray;
  }
  const root = { attributes, strings: inside, from: used };
  roots.set(strings, root);
  return root;
};

/** What the widget's stylesheet goes by, which leaves an element the app placed as the app styles it. */
const LOOK = /^data-cl-(?:avatar|button|error|notice|size)$/;

/** Finds a widget's part, whether the widget drew its element or the app did. */
export const partSelector = (name: string): string =>
  `:is([data-cl-part="${name}"], [data-cl-piece="${name}"])`;

/** What a template puts on its element, by name, and the template of what's inside it. */
const split = (template: TemplateResult) => {
  const { attributes, strings, from } = rootOf(template.strings as TemplateStringsArray);
  const values = new Map<string, unknown>();
  for (const { name: written, text, from: first, count } of attributes) {
    if (LOOK.test(written)) continue;
    const name = written === "data-cl-part" ? "data-cl-piece" : written;
    const given = template.values.slice(first, first + count).map(resolveValue);
    values.set(
      name,
      text
        ? text.reduce((all, part, index) => {
            const value = given[index - 1];
            return all + (value === nothing ? "" : String(value ?? "")) + part;
          })
        : given[0],
    );
  }
  const content =
    strings && ({ ...template, strings, values: template.values.slice(from) } as TemplateResult);
  return { values, content };
};

export interface PieceOptions {
  name: string;
  key?: unknown;
  /** Whether the app draws what's inside, and the widget only the element's attributes and events. */
  ownContent?: boolean;
  /** Attributes the app set itself, which the widget leaves alone. */
  ownAttributes?: ReadonlySet<string>;
  /** Attributes the widget drew on the server, which are its own to change and remove. */
  drawn?: Iterable<string>;
}

type Handler = (event: Event) => void;

/** One of the app's elements, kept as the widget would draw that part. */
class Piece {
  readonly #attributes: Set<string>;
  readonly #handlers = new Map<string, Handler | undefined>();
  #before: Comment | undefined;

  constructor(
    readonly element: HTMLElement,
    public options: PieceOptions,
  ) {
    this.#attributes = new Set(options.drawn);
  }

  readonly #onEvent = (event: Event) => this.#handlers.get(event.type)?.call(this.element, event);

  render(template: Template): void {
    const { element, options } = this;
    const { values, content } =
      template === nothing
        ? { values: new Map<string, unknown>([["?hidden", true]]), content: undefined }
        : split(template as TemplateResult);
    const stale = new Set(this.#attributes);
    // The app's own words name a button or a field, and a label would hide them from a screen reader.
    const named =
      (options.ownContent &&
        element.tagName === "BUTTON" &&
        Boolean(element.textContent?.trim())) ||
      Boolean((element as HTMLTextAreaElement).labels?.length);
    for (const type of this.#handlers.keys()) this.#handlers.set(type, undefined);
    for (const [given, value] of values) {
      const name = given.replace(/^[.?@]/, "");
      if (given.startsWith("@")) {
        if (!this.#handlers.has(name)) element.addEventListener(name, this.#onEvent);
        this.#handlers.set(name, value as Handler);
        continue;
      }
      if (options.ownAttributes?.has(name)) {
        stale.delete(name);
        this.#attributes.delete(name);
        continue;
      }
      if (named && (name === "aria-label" || name === "title")) continue;
      if (given.startsWith(".")) {
        const properties = element as unknown as Record<string, unknown>;
        if (properties[name] !== value) properties[name] = value;
        continue;
      }
      const text = given.startsWith("?") ? (value ? "" : undefined) : value;
      if (text === undefined || text === null || text === nothing) continue;
      stale.delete(name);
      this.#attributes.add(name);
      if (element.getAttribute(name) !== String(text)) element.setAttribute(name, String(text));
    }
    for (const name of stale) {
      element.removeAttribute(name);
      this.#attributes.delete(name);
    }
    if (options.ownContent) return;
    if (!this.#before) {
      if (!content) return;
      this.#before = element.ownerDocument.createComment("");
      element.replaceChildren(this.#before);
    }
    render(content ?? nothing, element, { renderBefore: this.#before });
  }

  /** Leaves the element as the app made it. */
  release(): void {
    for (const type of this.#handlers.keys()) this.element.removeEventListener(type, this.#onEvent);
    this.#handlers.clear();
    for (const name of this.#attributes) this.element.removeAttribute(name);
    this.#attributes.clear();
    if (!this.#before) return;
    render(nothing, this.element, { renderBefore: this.#before });
    this.element.replaceChildren();
    this.#before = undefined;
  }
}

/** The elements an app gave a widget's parts. The app can add them before the widget is made. */
export class PieceLayout {
  readonly #pieces = new Set<Piece>();
  readonly #listeners = new Set<() => void>();
  #templates: PieceTemplates | undefined;

  /** Gives an element the part `options` names, until `remove` is called. */
  add(element: HTMLElement, options: PieceOptions) {
    const piece = new Piece(element, options);
    this.#pieces.add(piece);
    this.#draw(piece);
    return {
      update: (next: PieceOptions) => {
        piece.options = next;
        this.#draw(piece);
      },
      remove: () => {
        this.#pieces.delete(piece);
        piece.release();
      },
    };
  }

  #draw(piece: Piece) {
    if (this.#templates) piece.render(this.#templates(piece.options.name, piece.options.key));
  }

  /** The widget draws its parts here from now on, or no longer. */
  use(templates: PieceTemplates | undefined): void {
    this.#templates = templates;
    if (templates) this.render();
    else for (const piece of this.#pieces) piece.release();
  }

  render(): void {
    for (const piece of [...this.#pieces]) if (this.#pieces.has(piece)) this.#draw(piece);
    this.notify();
  }

  /** Tells listeners that what the widget shows may have changed. */
  notify(): void {
    for (const listener of [...this.#listeners]) listener();
  }

  /** Calls `listener` whenever the widget has drawn something new. */
  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
}

/** Runs `action` once what was just drawn is on the page: after the app's framework, in its layout. */
export const onceDrawn = (layout: PieceLayout | undefined, action: () => void): void => {
  if (layout) requestAnimationFrame(action);
  else action();
};

/** A part as a server sends it: its element's attributes, and the HTML inside. */
export const pieceMarkup = (
  template: Template,
): { attributes: Record<string, string>; html: string } => {
  if (template === nothing) return { attributes: { hidden: "" }, html: "" };
  const { values, content } = split(template as TemplateResult);
  const attributes: Record<string, string> = {};
  for (const [given, value] of values) {
    if (given.startsWith("@") || value === nothing || value === undefined || value === null)
      continue;
    if (given.startsWith("?") || given === ".checked") {
      if (value) attributes[given.slice(1)] = "";
    } else if (!given.startsWith(".")) attributes[given] = String(value);
    else if (value) attributes[given.slice(1)] = String(value);
  }
  return { attributes, html: content ? templateHtml(content) : "" };
};
