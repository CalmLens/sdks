// What a binding needs to host a widget in an element of its own: the options it reads, the HTML a
// server sends, how to mount it and what its handle offers. The Solid and Angular bindings are made
// from these, so each widget is described once for both.

import type { ViewerClaims } from "../client/CalmLensTypes";
import { mergeClassNames, type WidgetClassNames } from "../ui/ClassNames";
import { mergeIcons, type WidgetIcons } from "../ui/Icons";
import type { LocaleInput } from "../ui/Locale";
import type { CalmLensMessages } from "../ui/Messages";
import type { WidgetHandle, WidgetLook } from "../ui/MountedWidget";
import { attributesHtml } from "../ui/ServerHtml";
import { serverRoot } from "../ui/ServerTheme";
import type { SiteTheme } from "../ui/SiteTheme";
import type { CalmLensProvidedOptions } from "../ui/UploadController";

/** Defaults for every CalmLens widget in a part of the page. */
export interface HostedDefaults extends CalmLensProvidedOptions<File> {
  viewerClaims?: ViewerClaims;
  theme?: SiteTheme | null;
  messages?: Partial<CalmLensMessages>;
  icons?: WidgetIcons;
  classNames?: WidgetClassNames;
  locale?: LocaleInput;
}

export type ServerAttributes = Record<string, string | number | undefined>;

export interface HostedWidget<O extends object, H extends object> {
  readonly name: string;
  /** The element it's shown in. */
  readonly tag: string;
  /** Every option it reads. A binding gives anything else to the element. */
  readonly optionNames: readonly string[];
  /** The handle's methods, and what its values are before the widget is on the page. */
  readonly methods: readonly (keyof H & string)[];
  readonly values?: Partial<H>;
  /** The options with a provider's defaults beneath them. */
  readonly withDefaults: (options: O, defaults: HostedDefaults) => O;
  /** What the server sends: the element's own attributes, and the HTML in it. */
  readonly server: (options: O) => { attributes: ServerAttributes; html: string };
  /** Shows the widget in the element, which may have what the server sent. */
  readonly mount: (root: HTMLElement, options: O) => WidgetHandle<O> & object;
}

/** Merges a provider's defaults over those of the provider around it. */
export const mergeDefaults = (outer: HostedDefaults, inner: HostedDefaults): HostedDefaults => {
  const merged: Record<string, unknown> = { ...outer };
  for (const [name, value] of Object.entries(inner)) if (value !== undefined) merged[name] = value;
  const both = <T extends object>(first?: T, second?: T) =>
    first || second ? ({ ...first, ...second } as T) : undefined;
  return {
    ...merged,
    viewerClaims: both(outer.viewerClaims, inner.viewerClaims),
    messages: both(outer.messages, inner.messages),
    icons: both(outer.icons, inner.icons),
    classNames: mergeClassNames(outer.classNames, inner.classNames),
  };
};

/** The options that are set, over the defaults of the names a widget takes from a provider. */
export const takeDefaults =
  (...names: (keyof HostedDefaults)[]) =>
  <O extends object>(options: O, defaults: HostedDefaults): O => {
    const merged: Record<string, unknown> = {};
    for (const name of names) if (defaults[name] !== undefined) merged[name] = defaults[name];
    for (const [name, value] of Object.entries(options))
      if (value !== undefined) merged[name] = value;
    const own = options as HostedDefaults;
    for (const name of ["messages", "viewerClaims"] as const) {
      if (names.includes(name) && defaults[name] && own[name])
        merged[name] = { ...defaults[name], ...own[name] };
    }
    const icons = mergeIcons(defaults.icons, own.icons);
    if (icons) merged.icons = icons;
    const classNames = mergeClassNames(defaults.classNames, own.classNames);
    if (classNames) merged.classNames = classNames;
    if (defaults.locale !== undefined && own.locale === undefined) merged.locale = defaults.locale;
    return merged as O;
  };

/** Hosts a widget that draws in any element it's given. */
export const hostWidget = <
  O extends object,
  W extends WidgetHandle<O>,
  H extends object = Omit<W, keyof WidgetHandle<O>>,
>({
  name,
  optionNames,
  methods = [],
  values,
  withDefaults = takeDefaults("theme"),
  attributes = (options) => serverRoot(name, options as WidgetLook),
  preview,
  create,
}: {
  name: string;
  optionNames: readonly string[];
  methods?: readonly (keyof H & string)[];
  values?: Partial<H>;
  withDefaults?: (options: O, defaults: HostedDefaults) => O;
  attributes?: (options: O) => ServerAttributes;
  preview: (options: O) => string;
  create: (root: HTMLElement, options: O) => W;
}): HostedWidget<O, H> => ({
  name,
  tag: "div",
  optionNames,
  methods,
  values,
  withDefaults,
  server: (options) => ({ attributes: attributes(options), html: preview(options) }),
  mount: create,
});

/**
 * Hosts a widget that loads its content, such as comments. What the server sent stays until then,
 * as long as the options that choose the content are the ones it was made with.
 */
export const hostLoadedWidget = <O extends object, W extends WidgetHandle<O>, H extends object>({
  name,
  optionNames,
  identity,
  methods,
  preview,
  look,
  create,
}: {
  name: string;
  optionNames: readonly string[];
  /** The options that choose the content. */
  identity: readonly (keyof O)[];
  methods: readonly (keyof H & string)[];
  preview: (options: O) => string;
  look: (options: O) => Parameters<typeof serverRoot>[1];
  create: (root: HTMLElement, options: O, onLoaded: () => void) => W;
}): HostedWidget<O, H> => ({
  name,
  tag: "div",
  optionNames: [...optionNames, "initialPage"],
  methods,
  withDefaults: takeDefaults("baseUrl", "cdnBaseUrl"),
  server: (options) => ({
    attributes: {},
    html: `<div${attributesHtml(serverRoot(name, look(options)))}>${preview(options)}</div>`,
  }),
  mount: (root, initial) => {
    const served = [...root.childNodes];
    const own = document.createElement("div");
    own.setAttribute("data-cl-widget", name);
    if (served.length > 0) own.style.display = "none";
    root.append(own);
    const show = () => {
      for (const node of served.splice(0)) node.remove();
      own.style.display = "";
    };
    const widget = create(own, initial, show);
    const handle = Object.create(widget) as W;
    return Object.assign(handle, {
      update: (options: O) => {
        if (identity.some((option) => options[option] !== initial[option])) show();
        widget.update(options);
      },
      destroy: () => {
        widget.destroy();
        own.remove();
      },
      ...Object.fromEntries(
        methods.map((method) => [
          method,
          (...args: unknown[]) =>
            (widget as unknown as Record<string, (...given: unknown[]) => unknown>)[method]?.(
              ...args,
            ),
        ]),
      ),
    });
  },
});

type Listener = (detail: never) => void;

/** Whether two options are the same: frameworks often pass an equal new object or list. */
const isSame = (first: unknown, second: unknown): boolean => {
  if (Object.is(first, second)) return true;
  if (typeof first !== "object" || typeof second !== "object" || !first || !second) return false;
  const kind = Object.getPrototypeOf(first);
  if (kind !== Object.getPrototypeOf(second)) return false;
  if (kind !== Object.prototype && kind !== Array.prototype) return false;
  const names = Object.keys(first);
  return (
    names.length === Object.keys(second).length &&
    names.every((name) =>
      isSame((first as Record<string, unknown>)[name], (second as Record<string, unknown>)[name]),
    )
  );
};

/** Hosts a widget that is a custom element, whose options are properties and callbacks are events. */
export const hostElement = <O extends object, H extends object>({
  name,
  element,
  optionNames,
  properties,
  defaults = {},
  events,
  methods,
  withDefaults,
  toProperties = (options) => options as Record<string, unknown>,
  preview,
}: {
  name: string;
  element: () => CustomElementConstructor;
  optionNames: readonly string[];
  /** The element's properties that are set from the options. */
  properties: readonly string[];
  /** What a property is when its option isn't set, where that isn't `undefined`. */
  defaults?: Record<string, unknown>;
  /** The event that calls each callback. */
  events: Record<string, string>;
  methods: Record<keyof H & string, (root: HTMLElement) => unknown>;
  withDefaults: (options: O, defaults: HostedDefaults) => O;
  toProperties?: (options: O) => Record<string, unknown>;
  preview: (options: O) => string;
}): HostedWidget<O, H> => {
  const tag = `calmlens-${name}`;
  return {
    name,
    tag,
    optionNames: [...optionNames, ...Object.keys(events)],
    methods: Object.keys(methods) as (keyof H & string)[],
    withDefaults,
    server: (options) => ({ attributes: {}, html: preview(options) }),
    mount: (root, initial) => {
      let options = initial;
      const target = root as unknown as Record<string, unknown>;
      const shown: Record<string, unknown> = {};
      const set = () => {
        const next = toProperties(options);
        // The URL last, so what it's asked for with is already known
        for (const property of [...properties].sort(
          (first, second) => Number(first === "src") - Number(second === "src"),
        )) {
          const value = next[property] === undefined ? defaults[property] : next[property];
          // Setting a property that never had a value would only draw the widget again
          if (isSame(value, shown[property])) continue;
          shown[property] = value;
          target[property] = value;
        }
      };
      const stop = Object.entries(events).map(([option, type]) => {
        const listener = (event: Event) => {
          // A widget inside this one has events of the same names
          if (event.target !== root) return;
          const { detail } = event as CustomEvent;
          (options as Record<string, Listener | undefined>)[option]?.((detail ?? event) as never);
        };
        root.addEventListener(type, listener);
        return () => root.removeEventListener(type, listener);
      });
      if (!customElements.get(tag)) customElements.define(tag, element());
      // Off the page it does nothing, so it starts once, with every option
      const place = document.createComment("");
      root.replaceWith(place);
      set();
      place.replaceWith(root);
      return {
        update: (next: O) => {
          options = next;
          set();
        },
        destroy: () => {
          // Taking the element off the page, which the binding does, is what stops the widget
          for (const remove of stop) remove();
        },
        ...Object.fromEntries(
          Object.entries(methods).map(([method, run]) => [
            method,
            () => (run as (element: HTMLElement) => unknown)(root),
          ]),
        ),
      };
    },
  };
};

/** The widget's whole HTML, element and all. */
export const hostedHtml = <O extends object>(
  { tag, server }: Pick<HostedWidget<O, object>, "tag" | "server">,
  options: O,
): string => {
  const { attributes, html } = server(options);
  const open = `<${tag}${attributesHtml(attributes)}>`;
  return tag === "img" ? open : `${open}${html}</${tag}>`;
};

/**
 * What a ref to the widget holds: its element, methods and values. It's made before the widget is
 * on the page, when its methods do nothing.
 */
export const createHostedHandle = <O extends object, H extends object>(
  { methods, values }: Pick<HostedWidget<O, H>, "methods" | "values">,
  current: () => { root?: HTMLElement; widget?: object },
): H & { readonly element: HTMLElement | null } => {
  const read = (name: string) => (current().widget as Record<string, unknown> | undefined)?.[name];
  const handle = {
    get element() {
      return current().root ?? null;
    },
  };
  for (const method of methods)
    Object.defineProperty(handle, method, {
      enumerable: true,
      value: (...args: unknown[]) => {
        const { widget } = current();
        return (read(method) as ((...given: unknown[]) => unknown) | undefined)?.apply(
          widget,
          args,
        );
      },
    });
  for (const [name, fallback] of Object.entries(values ?? {}))
    Object.defineProperty(handle, name, { enumerable: true, get: () => read(name) ?? fallback });
  return handle as H & { readonly element: HTMLElement | null };
};
