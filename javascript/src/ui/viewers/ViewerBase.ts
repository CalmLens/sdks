import { widgetButton } from "../Button";
import { clearClassNames, syncClassNames, type WidgetClassNames } from "../ClassNames";
import { type Child, el, pageDraw } from "../Dom";
import { renderWidgetCrashFallback } from "../ErrorFallback";
import {
  clearLocaleAttributes,
  type LocaleInput,
  resolveLocaleMessages,
  syncLocaleAttributes,
} from "../Locale";
import type { ViewerOptions } from "./ViewerAsset";
import { drawError, drawLoading } from "./ViewerContent";
import { resolveViewerMessages, type ViewerMessages } from "./ViewerMessages";
import { ViewerUrls } from "./ViewerUrls";

let ids = 0;
/** A document-unique ID for ARIA references. */
export const viewerId = (name: string): string => `calmlens-${name}-${++ids}`;

/** A viewer mounted into an element, which it owns the children of. */
export interface AssetViewer<O extends ViewerOptions = ViewerOptions> {
  /** The last error that caused the viewer to enter the `error` state, if any. */
  readonly error?: Error;
  /** Shows new options, loading again only when what is shown changed. */
  update(options: O): void;
  /** Stops loading and empties the element. */
  destroy(): void;
}

export type ViewerState = "loading" | "loaded" | "error";

/**
 * What every viewer shares: the element's class and state, its URLs, its messages, and a load
 * that runs again (cancelling the last) only when the options change what is shown. Functions in
 * the options, such as `onExpired`, may change on every render without loading again.
 */
export abstract class ViewerBase<O extends ViewerOptions> implements AssetViewer<O> {
  protected readonly root: HTMLElement;
  /** The viewer's content box inside `root`, which fills it whatever `root`'s own display is. */
  protected readonly frame: HTMLElement;
  protected options!: O;
  protected messages!: ViewerMessages;
  protected urls!: ViewerUrls;
  #key?: string;
  #refs?: readonly unknown[];
  #abort?: AbortController;
  #error?: Error;

  /** The last error recorded before entering the `error` state. */
  get error(): Error | undefined {
    return this.#error;
  }

  protected recordError(error: unknown): void {
    this.#error =
      error instanceof Error ? error : new Error(error ? String(error) : "Viewer failed to load");
  }

  /** Call `update` with the first options once constructed. */
  constructor(root: HTMLElement, kind: string) {
    this.root = root;
    root.setAttribute("data-cl-widget", "viewer");
    root.dataset.clKind = kind;
    this.frame = el("div", { "data-cl-part": "viewer-frame" });
    root.replaceChildren(this.frame);
  }

  /** What the viewer shows, beyond the asset's identity: a change loads it again. */
  protected abstract describe(options: O): unknown;

  /** Reference-compared values (such as large strings) kept out of `JSON.stringify`. */
  protected describeRefs(_options: O): readonly unknown[] {
    return [];
  }

  /** Loads and renders what the options show; stops when `signal` aborts. */
  protected abstract load(signal: AbortSignal): void | Promise<void>;

  update(options: O): void {
    this.options = options;
    if (this.urls) this.urls.options = options;
    const { asset, viewerClaims, label, messages } = options;
    const classNames = (options as { classNames?: WidgetClassNames }).classNames;
    const locale = (options as { locale?: LocaleInput }).locale;
    // The asset URL isn't part of the key: a fresh signed URL for the same asset loads nothing again.
    const key = JSON.stringify([
      asset.projectId,
      asset.id,
      viewerClaims,
      label,
      messages,
      typeof locale === "string" ? locale : locale?.code,
      options.icons,
      this.describe(options),
    ]);
    const refs = this.describeRefs(options);
    const sameRefs =
      this.#refs !== undefined &&
      refs.length === this.#refs.length &&
      refs.every((value, index) => Object.is(value, this.#refs![index]));
    if (key === this.#key && sameRefs) {
      syncLocaleAttributes(this.root, locale);
      syncClassNames(this.root, classNames);
      return;
    }
    this.#key = key;
    this.#refs = refs;
    this.#abort?.abort();
    const abort = new AbortController();
    this.#abort = abort;
    this.messages = resolveViewerMessages(resolveLocaleMessages("viewer", locale, messages));
    this.urls = new ViewerUrls(options);
    this.#error = undefined;
    this.state = "loading";
    syncLocaleAttributes(this.root, locale);
    syncClassNames(this.root, classNames);
    void (async () => {
      try {
        await this.load(abort.signal);
        if (!abort.signal.aborted) syncClassNames(this.root, classNames);
      } catch (error) {
        if (!abort.signal.aborted) {
          this.recordError(error);
          try {
            this.fail();
            syncClassNames(this.root, classNames);
          } catch (renderError) {
            renderWidgetCrashFallback(this.root, renderError);
          }
        }
      }
    })();
  }

  destroy(): void {
    clearClassNames(this.root);
    clearLocaleAttributes(this.root);
    this.#abort?.abort();
    this.#abort = undefined;
    this.#key = undefined;
    this.#refs = undefined;
    this.root.replaceChildren();
    this.frame.replaceChildren();
  }

  protected set state(state: ViewerState) {
    this.root.dataset.clState = state;
    this.root.setAttribute("aria-busy", String(state === "loading"));
  }

  /** Shows the viewer's failure notice, with any fallback link. */
  protected abstract fail(): void;

  /** Shows why the content can't be, with a button to load it again and any other way to it. */
  protected showError(message: string, ...children: Child[]): void {
    this.state = "error";
    const retry = el("button", { ...widgetButton("outline"), type: "button" }, [
      this.messages.retry,
    ]);
    retry.addEventListener("click", () => this.#reload());
    this.frame.replaceChildren(drawError(pageDraw, message, retry, ...children));
  }

  #reload(): void {
    this.#key = undefined;
    this.update(this.options);
  }

  /** The loading notice, shown until the content arrives. */
  protected loadingNotice(): HTMLElement {
    return drawLoading(pageDraw, this.messages.loading, this.options.icons);
  }
}
