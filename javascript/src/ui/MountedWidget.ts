import { nothing, render, type TemplateResult } from "lit-html";
import type { WidgetIcons } from "./Icons";
import { templateHtml } from "./ServerHtml";
import type { SiteTheme, SiteThemeFont } from "./SiteTheme";
import { syncUploaderTheme, uploaderThemeKey } from "./UploaderTheme";

/** How a widget looks. Every widget takes these options. */
export interface WidgetLook {
  /** Your site's theme. Without one, the widget takes your page's `--calmlens-*` styles. */
  theme?: SiteTheme | null;
  font?: SiteThemeFont;
  icons?: WidgetIcons;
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

/** A widget drawn into an element of the page, from its options and its own state. */
export abstract class MountedWidget<O extends WidgetLook> implements WidgetHandle<O> {
  protected options: O;
  protected destroyed = false;
  /** Whether this only makes HTML: it has no element, and nothing it does may reach outside. */
  protected readonly server: boolean;
  readonly #before!: Comment;
  #themeKey = "";
  #stopTheme: (() => void) | undefined;

  constructor(
    protected readonly root: HTMLElement,
    name: string,
    options: O,
  ) {
    this.options = options;
    this.server = ServerRoot.is(root);
    if (this.server) return;
    root.setAttribute("data-cl-widget", name);
    // A marker of this widget's own, so mounting again on the same element starts afresh.
    this.#before = root.ownerDocument.createComment("");
    root.replaceChildren(this.#before);
  }

  mount(): this {
    this.#syncTheme();
    this.render();
    return this;
  }

  update(options: O): void {
    if (this.destroyed) return;
    const previous = this.options;
    this.options = options;
    this.#syncTheme();
    this.optionsChanged(previous);
    this.render();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.#stopTheme?.();
    render(nothing, this.root, { renderBefore: this.#before });
    this.root.replaceChildren();
  }

  /** The widget as it's first drawn, for a server to send. */
  html(): string {
    const template = this.template();
    return template === nothing ? "" : templateHtml(template as TemplateResult);
  }

  protected abstract template(): TemplateResult | typeof nothing;

  protected optionsChanged(_previous: O): void {}

  protected render(): void {
    if (!this.destroyed && !this.server)
      render(this.template(), this.root, { renderBefore: this.#before });
  }

  /** The language of the page around the widget, for dates. */
  protected get locale(): string | undefined {
    const lang = ServerRoot.is(this.root)
      ? (this.root.lang ?? SERVER_LOCALE)
      : this.root.closest("[lang]")?.getAttribute("lang");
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

  #syncTheme(): void {
    const { theme, font } = this.options;
    const key = uploaderThemeKey(this.options);
    if (key === this.#themeKey) return;
    this.#themeKey = key;
    this.#stopTheme?.();
    this.#stopTheme =
      theme === undefined
        ? undefined
        : syncUploaderTheme(this.root, { theme, font }, async () => undefined);
  }
}
