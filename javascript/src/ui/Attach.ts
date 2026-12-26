// Puts any widget where an element already is, on a page with no framework: `attach` in the browser,
// and `renderWidget` for the HTML a server sends before it. Each widget is a value of its own
// (`imageWidget`, `commentsWidget`), so a bundle has only the widgets it names.

import { setStringAttr } from "./ElementUtils";
import { escapeHtml } from "./EscapeHtml";
import { attributesHtml } from "./ServerHtml";

/** Marks the HTML `renderWidget` made, with the widget's name. */
const SERVER_ATTRIBUTE = "data-cl-attach";

/** What a widget takes from the element it stands in for, so the page's own CSS still applies. */
const KEPT_ATTRIBUTES = ["id", "class", "style"];

export interface MountedWidgetElement<O> {
  update(options: Partial<O>): void;
  destroy(): void;
}

/** A widget `attach` and `renderWidget` take, such as `uploaderWidget`. */
export interface AttachableWidget<O extends object, E extends HTMLElement = HTMLElement> {
  readonly name: string;
  /** @internal Makes the element that shows the widget. */
  readonly create: () => E;
  /** @internal Uses the page's own element, rather than one made for the widget. */
  readonly reuses?: (element: Element) => boolean;
  /** @internal Sets up the element, which `place` puts on the page. */
  readonly mount: (element: E, options: O, place: () => void) => MountedWidgetElement<O>;
  /** @internal */
  readonly render: (options: O, attributes: string, page: { lang?: string }) => string;
}

export interface AttachedWidget<O extends object, E extends HTMLElement = HTMLElement> {
  /** The widget's element, which dispatches its events and has its methods. */
  readonly element: E;
  /** Changes these options. The others stay as they are. */
  update(options: Partial<O>): void;
  /** Removes the widget and puts back what was there. */
  destroy(): void;
}

const isLoading = (element: Element) =>
  element.matches('[aria-busy=""], [aria-busy="true"]') ||
  element.querySelector('[aria-busy="true"]') !== null;

/** Calls back once the widget has its own content, or an error, to show. */
const whenLoaded = (element: Element, callback: () => void): (() => void) => {
  if (!isLoading(element)) {
    callback();
    return () => {};
  }
  const observer = new MutationObserver(() => {
    if (isLoading(element)) return;
    observer.disconnect();
    callback();
  });
  observer.observe(element, {
    attributes: true,
    attributeFilter: ["aria-busy"],
    childList: true,
    subtree: true,
  });
  return () => observer.disconnect();
};

/**
 * Shows a widget in place of an element on the page.
 *
 * - An element of your own is swapped for the widget, which keeps its `id`, `class` and `style`.
 * - HTML from `renderWidget` stays on the page and is taken over: what the server rendered shows
 *   until the widget has its own content.
 * - `imageWidget` uses an `<img>` as it is.
 *
 * `destroy` puts back what was there. Browser only.
 */
export const attach = <O extends object, E extends HTMLElement>(
  element: Element,
  widget: AttachableWidget<O, E>,
  options: O,
): AttachedWidget<O, E> => {
  if (widget.reuses?.(element)) {
    const mounted = widget.mount(element as E, options, () => {});
    return { element: element as E, ...mounted };
  }

  const host = widget.create();
  if (element.getAttribute(SERVER_ATTRIBUTE) !== widget.name) {
    for (const name of KEPT_ATTRIBUTES) setStringAttr(host, name, element.getAttribute(name));
    const mounted = widget.mount(host, options, () => element.replaceWith(host));
    return {
      element: host,
      update: mounted.update,
      destroy: () => {
        host.replaceWith(element);
        mounted.destroy();
      },
    };
  }

  const served = [...element.childNodes];
  host.hidden = true;
  const mounted = widget.mount(host, options, () => element.append(host));
  // The stylesheet's `display` for the element, or its own, would win over `hidden`
  const { display } = host.style;
  host.style.setProperty("display", "none", "important");
  const stopWaiting = whenLoaded(host, () => {
    for (const node of served) node.remove();
    host.hidden = false;
    host.style.display = display;
    if (!host.getAttribute("style")) host.removeAttribute("style");
  });
  return {
    element: host,
    update: mounted.update,
    destroy: () => {
      stopWaiting();
      element.replaceChildren(...served);
      mounted.destroy();
    },
  };
};

/** Attributes of your own for the element `renderWidget` makes, such as an `id` to find it by. */
export type RenderedAttributes = Record<string, string>;

/**
 * The widget's HTML, for a server to send. `attach` takes it over in the browser, given the same
 * widget and options. It makes no requests, and has none of the options' tokens or callbacks.
 *
 * What a server can show depends on what you pass: comments and reviews need an `initialPage`, and
 * without one the media picker and the review queue say they're loading. Dates are in the language
 * of a `lang` attribute, or English, and in UTC until the browser shows them in the visitor's own.
 */
export const renderWidget = <O extends object, E extends HTMLElement>(
  widget: AttachableWidget<O, E>,
  options: O,
  attributes: RenderedAttributes = {},
): string =>
  widget.render(
    options,
    Object.entries(attributes)
      .map(([name, value]) => {
        if (!/^[a-z][\w:.-]*$/i.test(name)) throw new TypeError(`Not an attribute name: ${name}`);
        return ` ${name}="${escapeHtml(value)}"`;
      })
      .join(""),
    { lang: attributes.lang },
  );

/** The properties of an element that are its widget's options. */
export type ElementOptions<E, K extends PropertyKey, R extends keyof E = never> = Partial<
  Pick<E, Extract<K, keyof E>>
> &
  Required<Pick<E, R>>;

/** Makes a widget `attach` takes of a custom element. */
export const createElementWidget = <O extends object, E extends HTMLElement>({
  name,
  element,
  optionNames,
  preview,
  root,
}: {
  name: string;
  element: new () => E;
  optionNames: readonly string[];
  /** What the server shows. Options it alone reads, such as `initialPage`, needn't be in `optionNames`. */
  preview?: (options: O, page: { lang?: string }) => string;
  /** What the widget sets on its own element, which the page's styles go by. */
  root?: (options: O) => Record<string, string | undefined> | undefined;
}): AttachableWidget<O, E> => {
  const tag = `calmlens-${name}`;
  const set = (target: E, options: Partial<O>) => {
    for (const option of optionNames) {
      if (option in options)
        (target as Record<string, unknown>)[option] = options[option as keyof O];
    }
  };
  return {
    name,
    create: () => {
      if (!customElements.get(tag)) customElements.define(tag, element);
      return document.createElement(tag) as E;
    },
    mount: (target, options, place) => {
      const given = Object.entries(options).filter(([, value]) => value !== undefined);
      set(target, Object.fromEntries(given) as Partial<O>);
      place();
      // Leaving the page is what stops an element
      return { update: (changes) => set(target, changes), destroy: () => target.remove() };
    },
    render: (options, attributes, page) => {
      const html = preview?.(options, page) ?? "";
      const own = root?.(options);
      const served = own ? `<div${attributesHtml(own)}>${html}</div>` : html;
      return `<div ${SERVER_ATTRIBUTE}="${name}"${attributes}>${served}</div>`;
    },
  };
};
