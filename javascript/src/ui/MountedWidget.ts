import { nothing, render, type TemplateResult } from "lit-html";
import { clearClassNames, syncClassNames, type WidgetClassNames } from "./ClassNames";
import { renderWidgetCrashFallback } from "./ErrorFallback";
import type { WidgetIcons } from "./Icons";
import {
  clearLocaleAttributes,
  type LocaleInput,
  localeCode,
  syncLocaleAttributes,
} from "./Locale";
import { type PieceLayout, type PieceTemplates, partSelector } from "./Pieces";
import { templateHtml } from "./ServerHtml";
import type { SiteTheme, SiteThemeFont } from "./SiteTheme";
import { type ThemeSync, themeSync } from "./UploaderTheme";

/** How a widget looks. Every widget takes these options. */
export interface WidgetLook {
  /** Your site's theme. Without one, the widget takes your page's `--calmlens-*` styles. */
  theme?: SiteTheme | null;
  font?: SiteThemeFont;
  icons?: WidgetIcons;
  /** Extra CSS classes for the root element (`root`) or any `data-cl-part` / `data-cl-piece`. */
  classNames?: WidgetClassNames;
  /** BCP 47 tag (e.g. `"es"`, `"ar"`) or registered `CalmLensLocale` pack. Sets `lang` and `dir`. */
  locale?: LocaleInput;
  /** Called if rendering throws an unexpected error (crash isolation). */
  onError?: (error: unknown) => void;
}

/** What each `create…` function returns. */
export interface WidgetHandle<O> {
  /** Replaces every option. */
  update(options: O): void;
  destroy(): void;
}

/**
 * How the server writes dates when it isn't told the page's language. It can't know the visitor's
 * time zone, and the browser hydrates the same HTML, so both start from these.
 */
export const SERVER_LOCALE = "en-US";
export const SERVER_TIME_ZONE = "UTC";

/** Stands in for the element when there's no page to draw in, only HTML to make. */
export class ServerRoot {
  /** Keeps TypeScript from taking an element, which also has a `lang`, for one of these. */
  protected readonly server = true;

  constructor(
    /** The language of the page the HTML is for. */
    readonly lang?: string,
  ) {}

  /** For a constructor that takes an element, and checks for this one before it uses it. */
  static element(lang?: string): HTMLElement {
    return new ServerRoot(lang) as unknown as HTMLElement;
  }

  static is(root: unknown): root is ServerRoot {
    return root instanceof ServerRoot;
  }
}

/** A widget as a server draws it for a layout of the app's own: its parts, and what it shows. */
export interface PiecesPreview<S> {
  templates: PieceTemplates;
  state: S;
}

/**
 * A widget drawn into an element of the page, from its options and its own state. With a
 * `layout`, what's inside the element is the app's, and the widget draws only its `piece`s there.
 */
export abstract class MountedWidget<O extends WidgetLook, S extends object = object>
  implements WidgetHandle<O>
{
  protected options: O;
  protected destroyed = false;
  /** Whether this only makes HTML: it has no element, and nothing it does may reach outside. */
  protected readonly server: boolean;
  readonly #before!: Comment;
  readonly #theme!: ThemeSync;
  #state: S | undefined;

  constructor(
    protected readonly root: HTMLElement,
    name: string,
    options: O,
    protected readonly layout?: PieceLayout,
  ) {
    this.options = options;
    this.server = ServerRoot.is(root);
    if (this.server) return;
    this.#theme = themeSync(root);
    root.setAttribute("data-cl-widget", name);
    if (layout) return;
    // A marker of this widget's own, so mounting again on the same element starts afresh.
    this.#before = root.ownerDocument.createComment("");
    root.replaceChildren(this.#before);
  }

  mount(): this {
    if (this.server) return this;
    try {
      this.#theme.update(this.options);
      syncLocaleAttributes(this.root, this.options.locale);
      if (this.layout) {
        this.#state = undefined;
        this.layout.use((name, key) => this.piece(name, key));
        syncClassNames(this.root, this.options.classNames);
      } else this.render();
    } catch (error) {
      renderWidgetCrashFallback(this.root, error, this.options.onError);
    }
    return this;
  }

  update(options: O): void {
    if (this.destroyed) return;
    const previous = this.options;
    this.options = options;
    if (this.server) return;
    try {
      this.#theme.update(this.options);
      syncLocaleAttributes(this.root, this.options.locale);
      this.optionsChanged(previous);
      this.render();
    } catch (error) {
      renderWidgetCrashFallback(this.root, error, this.options.onError);
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    clearClassNames(this.root);
    clearLocaleAttributes(this.root);
    this.#theme.stop();
    if (this.layout) {
      this.layout.use(undefined);
      return;
    }
    render(nothing, this.root, { renderBefore: this.#before });
    this.root.replaceChildren();
  }

  /** The widget as it's first drawn, for a server to send. */
  html(): string {
    const template = this.template();
    return template === nothing ? "" : templateHtml(template as TemplateResult);
  }

  /** The widget's parts as they're first drawn, for a server to send. */
  pieces(): PiecesPreview<S> {
    return { templates: (name, key) => this.piece(name, key), state: this.state };
  }

  /** What the widget shows now: the same object until it draws again. */
  get state(): S {
    this.#state ??= this.snapshot();
    return this.#state;
  }

  protected snapshot(): S {
    return {} as S;
  }

  protected abstract template(): TemplateResult | typeof nothing;

  /** One part of the widget, with one element around it, or `nothing` while it has no use. */
  protected piece(_name: string, _key?: unknown): TemplateResult | typeof nothing {
    return nothing;
  }

  /** The elements of one part, whether the widget drew them or the app did. */
  protected parts<E extends HTMLElement = HTMLElement>(name: string): E[] {
    return [...this.root.querySelectorAll<E>(partSelector(name))];
  }

  protected optionsChanged(_previous: O): void {}

  protected render(): void {
    if (this.destroyed || this.server) return;
    this.#state = undefined;
    try {
      if (this.layout) this.layout.render();
      else render(this.template(), this.root, { renderBefore: this.#before });
      syncLocaleAttributes(this.root, this.options.locale);
      syncClassNames(this.root, this.options.classNames);
    } catch (error) {
      renderWidgetCrashFallback(this.root, error, this.options.onError);
    }
  }

  /** The language of the widget or page around it, for dates. */
  protected get locale(): string | undefined {
    const explicit = localeCode(this.options.locale);
    const lang =
      explicit ??
      (ServerRoot.is(this.root)
        ? (this.root.lang ?? SERVER_LOCALE)
        : this.root.closest("[lang]")?.getAttribute("lang"));
    if (!lang) return undefined;
    try {
      return Intl.getCanonicalLocales(lang)[0];
    } catch {
      return undefined;
    }
  }

  /** The visitor's time zone, unless this is the server. */
  protected get timeZone(): string | undefined {
    return this.server ? SERVER_TIME_ZONE : undefined;
  }
}
