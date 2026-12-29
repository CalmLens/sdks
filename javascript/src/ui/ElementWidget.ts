import { BaseElement, numberAttribute, upgradeProperties } from "./ElementUtils";
import type { WidgetHandle, WidgetLook } from "./MountedWidget";

/** An element made from a widget: every option is a property, and the widget's methods work on it. */
export type WidgetElement<O, W, M extends keyof W> = HTMLElement & Partial<O> & Pick<W, M>;

const kebab = (name: string) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

/**
 * Makes a custom element of a widget. Text, number and boolean options can also be attributes.
 * It mounts once its `required` options are set.
 */
export const createWidgetElement = <
  O extends WidgetLook,
  W extends WidgetHandle<O>,
  M extends keyof W & string,
>({
  optionNames,
  attributes = {},
  required = [],
  create,
  methods,
}: {
  optionNames: readonly (keyof O & string)[];
  attributes?: Partial<Record<keyof O & string, "text" | "number" | "boolean">>;
  required?: readonly (keyof O & string)[];
  create: (root: HTMLElement, options: O) => W;
  methods: readonly M[];
}): (new () => WidgetElement<O, W, M>) => {
  const read = (element: Element, option: string): unknown => {
    const attribute = kebab(option);
    const kind =
      attributes[option as keyof O & string] ?? (option === "locale" ? "text" : undefined);
    switch (kind) {
      case "text":
        return element.getAttribute(attribute) ?? undefined;
      case "number":
        return numberAttribute(element, attribute);
      case "boolean":
        return element.hasAttribute(attribute) || undefined;
      default:
        return undefined;
    }
  };

  const observed = [
    ...Object.keys(attributes).map(kebab),
    ...(optionNames.includes("locale" as keyof O & string) && !("locale" in attributes)
      ? ["locale"]
      : []),
  ];

  class Widget extends BaseElement {
    static observedAttributes = observed;
    #values: Record<string, unknown> = {};
    #widget: W | undefined;
    #scheduled = false;

    connectedCallback() {
      upgradeProperties(this, optionNames);
      this.#sync();
    }

    disconnectedCallback() {
      this.#widget?.destroy();
      this.#widget = undefined;
    }

    attributeChangedCallback() {
      this.changed();
    }

    option(name: string): unknown {
      return this.#values[name] ?? read(this, name);
    }

    setOption(name: string, value: unknown): void {
      this.#values[name] = value;
      this.changed();
    }

    call(method: M, args: unknown[]): unknown {
      this.#sync();
      return (this.#widget?.[method] as ((...args: unknown[]) => unknown) | undefined)?.apply(
        this.#widget,
        args,
      );
    }

    /** Several options are often set together, so they're applied once. */
    changed(): void {
      if (!this.isConnected || this.#scheduled) return;
      this.#scheduled = true;
      queueMicrotask(() => {
        if (this.#scheduled && this.isConnected) this.#sync();
        this.#scheduled = false;
      });
    }

    #sync(): void {
      this.#scheduled = false;
      if (!this.isConnected) return;
      const options: Record<string, unknown> = {};
      for (const name of optionNames) {
        const value = this.option(name);
        if (value !== undefined) options[name] = value;
      }
      if (required.some((name) => options[name] === undefined)) return;
      if (this.#widget) this.#widget.update(options as unknown as O);
      else this.#widget = create(this, options as unknown as O);
    }
  }

  for (const name of optionNames)
    Object.defineProperty(Widget.prototype, name, {
      get(this: Widget) {
        return this.option(name);
      },
      set(this: Widget, value: unknown) {
        this.setOption(name, value);
      },
      configurable: true,
      enumerable: true,
    });
  for (const method of methods)
    Object.defineProperty(Widget.prototype, method, {
      value(this: Widget, ...args: unknown[]) {
        return this.call(method, args);
      },
      configurable: true,
      writable: true,
    });
  return Widget as unknown as new () => WidgetElement<O, W, M>;
};
