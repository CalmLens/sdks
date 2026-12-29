import {
  afterNextRender,
  DestroyRef,
  Directive,
  ElementRef,
  EventEmitter,
  effect,
  inject,
  NgZone,
  type OnInit,
  PLATFORM_ID,
  untracked,
} from "@angular/core";
import { createHostedHandle, type HostedWidget, hostedHtml } from "../hosted.js";
import { toTrustedHtml } from "../ui.js";
import { CALMLENS_DEFAULTS } from "./Defaults.js";

/** What `widget` holds. Its methods do nothing until the widget is on the page. */
export type WidgetRef<Handle> = Handle & { readonly element: HTMLElement | null };

type Callback = (...values: unknown[]) => unknown;

/** Shows a widget in an element inside its own, which has what the server sent, if anything. */
@Directive()
export abstract class CalmLensWidget<Options extends object, Handle extends object>
  implements OnInit
{
  /** The widget's element, methods and values. */
  readonly widget: WidgetRef<Handle>;

  readonly #spec: HostedWidget<Options, Handle>;
  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #defaults = inject(CALMLENS_DEFAULTS);
  readonly #isServer = inject(PLATFORM_ID) === "server";
  readonly #zone = inject(NgZone);
  readonly #callbacks = new WeakMap<object, Callback>();
  #root?: HTMLElement;
  #mounted?: ReturnType<HostedWidget<Options, Handle>["mount"]>;

  constructor(spec: HostedWidget<Options, Handle>) {
    this.#spec = spec;
    this.widget = createHostedHandle(spec, () => ({ root: this.#root, widget: this.#mounted }));
    // A widget's own timers and listeners aren't the app's, so they never check it for changes.
    afterNextRender(() => {
      const root = this.#root;
      if (root)
        this.#mounted = this.#zone.runOutsideAngular(() => spec.mount(root, untracked(this.#read)));
    });
    effect(() => {
      const options = this.#read();
      const className = this.elementClass();
      untracked(() => {
        if (className !== undefined && this.#root) this.#root.className = className;
        this.#zone.runOutsideAngular(() => this.#mounted?.update(options));
      });
    });
    inject(DestroyRef).onDestroy(() => {
      this.#mounted?.destroy();
      this.#mounted = undefined;
    });
  }

  ngOnInit(): void {
    const { tag, server } = this.#spec;
    const withClass = (options: Options) => {
      const { attributes, html } = server(options);
      return { html, attributes: { ...attributes, class: this.elementClass() } };
    };
    // Angular also leaves an input's plain attribute on the element, where a title is a tooltip.
    if (this.#spec.optionNames.includes("title")) this.#host.removeAttribute("title");
    if (this.#isServer) {
      this.#host.innerHTML = toTrustedHtml(
        hostedHtml({ tag, server: withClass }, untracked(this.#read)),
      );
      return;
    }
    const served = this.#host.firstElementChild;
    if (served?.localName === tag) {
      this.#root = served as HTMLElement;
      return;
    }
    const root = this.#host.ownerDocument.createElement(tag);
    for (const [name, value] of Object.entries(withClass(untracked(this.#read)).attributes)) {
      if (value === undefined) continue;
      if (name === "style") root.style.cssText = String(value);
      else root.setAttribute(name, String(value));
    }
    this.#host.replaceChildren(root);
    this.#root = root;
  }

  /** A class for the widget's own element, for one that isn't styled through its host. */
  protected elementClass(): string | undefined {
    return undefined;
  }

  /** The options that are set, over the defaults. An output counts only when it's listened to. */
  readonly #read = (): Options => {
    const options: Record<string, unknown> = {};
    for (const name of this.#spec.optionNames) {
      const member = (this as Record<string, unknown>)[name];
      if (member instanceof EventEmitter) {
        if (member.observed) options[name] = this.#inZone(member, (value) => member.emit(value));
      } else if (typeof member === "function") {
        const value = member();
        if (value !== undefined)
          options[name] =
            typeof value === "function" ? this.#inZone(value, value as Callback) : value;
      }
    }
    return this.#spec.withDefaults(options as Options, this.#defaults());
  };

  /** Runs the app's own function where Angular sees what it changes: one for each, always. */
  #inZone(key: object, run: Callback): Callback {
    const known = this.#callbacks.get(key);
    if (known) return known;
    const callback: Callback = (...values) => this.#zone.run(() => run(...values));
    this.#callbacks.set(key, callback);
    return callback;
  }
}
