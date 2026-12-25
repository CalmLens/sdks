import { nothing, render, type TemplateResult } from "lit-html";
import type { WidgetIcons } from "./Icons";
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

/** A widget drawn into an element of the page, from its options and its own state. */
export abstract class MountedWidget<O extends WidgetLook> implements WidgetHandle<O> {
  protected options: O;
  protected destroyed = false;
  readonly #before: Comment;
  #themeKey = "";
  #stopTheme: (() => void) | undefined;

  constructor(
    protected readonly root: HTMLElement,
    name: string,
    options: O,
  ) {
    this.options = options;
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

  protected abstract template(): TemplateResult | typeof nothing;

  protected optionsChanged(_previous: O): void {}

  protected render(): void {
    if (!this.destroyed) render(this.template(), this.root, { renderBefore: this.#before });
  }

  /** The language of the page around the widget, for dates. */
  protected get locale(): string | undefined {
    const lang = this.root.closest("[lang]")?.getAttribute("lang");
    if (!lang) return undefined;
    try {
      return Intl.getCanonicalLocales(lang)[0];
    } catch {
      return undefined;
    }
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
