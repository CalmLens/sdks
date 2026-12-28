// A PDF's pages in a row: pick one, put them in order and leave some out. Every binding mounts this one.

import { html, nothing, type TemplateResult } from "lit-html";
import { repeat } from "lit-html/directives/repeat.js";
import type { IconName } from "../Icons";
import { formatMessage } from "../Messages";
import { MountedWidget, ServerRoot, type WidgetHandle, type WidgetLook } from "../MountedWidget";
import { isSafeMediaUrl } from "../SafeUrl";
import { openPdfDocument } from "../viewers/PdfLoader";
import type { PdfAssetOptions } from "../viewers/ViewerAsset";
import { iconTemplate, noticeTemplate } from "../WidgetTemplates";
import { mergeText } from "../WidgetText";
import { DEFAULT_PAGE_STRIP_MESSAGES, type PageStripMessages } from "./Messages";
import { startPageDrag } from "./PageDrag";

/** The parts of a pdf.js `PDFDocumentProxy` the strip draws from. */
export interface PageStripDocument {
  numPages: number;
  getPage(page: number): Promise<{
    rotate: number;
    getViewport(options: { scale: number; rotation?: number }): { width: number; height: number };
    render(options: { canvas: HTMLCanvasElement; viewport: never }): {
      promise: Promise<unknown>;
      cancel(): void;
    };
  }>;
}

export interface PageStripOptions extends WidgetLook {
  /** The PDF's URL. */
  src?: string;
  /** The PDF, when the page has it open with pdf.js already. It stays yours to close. */
  document?: PageStripDocument;
  /** The pages to keep, in order, from 1. Defaults to all of them. */
  pages?: readonly number[];
  /** The page that is shown elsewhere, such as in a preview. */
  selected?: number;
  /** Turns the pages it keeps clockwise. */
  rotate?: 0 | 90 | 180 | 270;
  /** Names the pages for screen readers. */
  label?: string;
  disabled?: boolean;
  /** How pdf.js is loaded: see `enablePdf`. */
  pdf?: PdfAssetOptions;
  messages?: Partial<PageStripMessages>;
  /** Pages were moved, left out or added back. Without it, pages can only be picked. */
  onPagesChange?: (pages: number[]) => void;
  onSelect?: (page: number) => void;
}

export const PAGE_STRIP_OPTION_NAMES = [
  "src",
  "document",
  "pages",
  "selected",
  "rotate",
  "label",
  "disabled",
  "pdf",
  "messages",
  "theme",
  "font",
  "icons",
  "onPagesChange",
  "onSelect",
] as const satisfies readonly (keyof PageStripOptions)[];

export type PageStripWidget = WidgetHandle<PageStripOptions>;

/** The most a page is drawn at, in CSS pixels. */
const SHEET = { width: 112, height: 144 };

/** A page's place in the strip. One can be kept twice. */
interface Place {
  id: string;
  page: number;
}

const samePages = (a?: readonly number[], b?: readonly number[]) => String(a) === String(b);

class PageStrip extends MountedWidget<PageStripOptions> implements PageStripWidget {
  #document: PageStripDocument | undefined;
  #opening: AbortController | undefined;
  #failed = false;
  /** What the user has chosen, until the app passes something else. */
  #pages: readonly number[] | undefined;
  #selected: number | undefined;
  readonly #sheets = new Map<string, HTMLCanvasElement>();
  readonly #drawing = new Map<HTMLCanvasElement, { cancel(): void }>();
  #near: IntersectionObserver | undefined;
  #stopDrag: (() => void) | undefined;
  #announcement = "";

  constructor(root: HTMLElement, options: PageStripOptions) {
    super(root, "pages", options);
    this.#document = options.document;
  }

  override mount(): this {
    if (typeof IntersectionObserver !== "undefined")
      this.#near = new IntersectionObserver(
        (entries) => {
          for (const { isIntersecting, target } of entries)
            if (isIntersecting) this.#draw(target as HTMLCanvasElement);
        },
        { rootMargin: "300px" },
      );
    super.mount();
    void this.#open();
    return this;
  }

  override destroy(): void {
    this.#stopDrag?.();
    this.#opening?.abort();
    this.#clear();
    this.#near?.disconnect();
    super.destroy();
  }

  protected override optionsChanged(previous: PageStripOptions): void {
    const { src, document, pages, selected, rotate } = this.options;
    if (!samePages(pages, previous.pages)) this.#pages = undefined;
    if (selected !== previous.selected) this.#selected = undefined;
    if (rotate !== previous.rotate) this.#clear();
    if (src !== previous.src || document !== previous.document) {
      this.#pages = undefined;
      this.#selected = undefined;
      void this.#open();
    }
  }

  get #text(): PageStripMessages {
    return mergeText<PageStripMessages>(DEFAULT_PAGE_STRIP_MESSAGES, this.options.messages);
  }

  /** The pages it keeps, each with an ID of its own. */
  get #kept(): Place[] {
    const count = this.#document?.numPages;
    const all = Array.from({ length: count ?? 0 }, (_, index) => index + 1);
    const pages = this.#pages ?? this.options.pages ?? all;
    const seen = new Map<number, number>();
    return pages
      .filter((page) => count === undefined || (page >= 1 && page <= count))
      .map((page) => {
        const times = seen.get(page) ?? 0;
        seen.set(page, times + 1);
        return { id: `${page}:${times}`, page };
      });
  }

  async #open(): Promise<void> {
    this.#opening?.abort();
    const opening = new AbortController();
    const { signal } = opening;
    this.#opening = opening;
    this.#clear();
    this.#failed = false;
    const { src, document, pdf } = this.options;
    this.#document = document;
    if (document) {
      this.render();
      return;
    }
    if (!src) return;
    try {
      if (!isSafeMediaUrl(src)) throw new Error("The URL can't be opened");
      const opened = await openPdfDocument(src, pdf, signal);
      const close = () => void opened.loadingTask.destroy();
      if (signal.aborted) close();
      else {
        signal.addEventListener("abort", close, { once: true });
        this.#document = opened;
      }
    } catch {
      if (!signal.aborted) this.#failed = true;
    }
    if (!signal.aborted) this.render();
  }

  #retry(): void {
    void this.#open();
    this.render();
  }

  /** Forgets what was drawn. */
  #clear(): void {
    for (const task of this.#drawing.values()) task.cancel();
    this.#drawing.clear();
    this.#near?.disconnect();
    this.#sheets.clear();
  }

  /** The canvas for a page, which moves with it. */
  #sheet({ id, page }: Place, rotate: number) {
    if (this.server) return html`<canvas width="0"></canvas>`;
    const key = `${id}:${rotate}`;
    const known = this.#sheets.get(key);
    if (known) return known;
    const canvas = this.root.ownerDocument.createElement("canvas");
    canvas.dataset.clPage = String(page);
    canvas.dataset.clRotate = String(rotate);
    // Until it's drawn, about the shape most pages are.
    canvas.width = 0;
    this.#sheets.set(key, canvas);
    if (this.#document) {
      if (this.#near) this.#near.observe(canvas);
      else this.#draw(canvas);
    } else this.#sheets.delete(key);
    return canvas;
  }

  #draw(canvas: HTMLCanvasElement): void {
    this.#near?.unobserve(canvas);
    const document = this.#document;
    if (!document || this.#drawing.has(canvas)) return;
    let cancelled = false;
    let task: { cancel(): void } | undefined;
    this.#drawing.set(canvas, {
      cancel: () => {
        cancelled = true;
        task?.cancel();
      },
    });
    const draw = async () => {
      const page = await document.getPage(Number(canvas.dataset.clPage));
      if (cancelled) return;
      const rotation = (page.rotate + Number(canvas.dataset.clRotate)) % 360;
      const natural = page.getViewport({ scale: 1, rotation });
      const fit = Math.min(SHEET.width / natural.width, SHEET.height / natural.height);
      const density = Math.min(2, globalThis.devicePixelRatio || 1);
      const viewport = page.getViewport({ scale: fit * density, rotation });
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      canvas.style.aspectRatio = `${canvas.width} / ${canvas.height}`;
      const drawing = page.render({ canvas, viewport: viewport as never });
      task = drawing;
      await drawing.promise;
      canvas.setAttribute("data-cl-drawn", "");
    };
    // A page that can't be drawn still has its number, and one cancelled isn't an error.
    draw().catch(() => {});
  }

  #select(page: number): void {
    this.#selected = page;
    this.options.onSelect?.(page);
    this.render();
  }

  #change(next: readonly number[], announcement: string, focus?: () => HTMLElement | null): void {
    const before = this.#positions();
    this.#pages = next;
    this.#announcement = announcement;
    this.render();
    this.#animate(before);
    focus?.()?.focus({ preventScroll: true });
    this.options.onPagesChange?.([...next]);
  }

  #move(from: number, to: number, action?: "earlier" | "later"): void {
    const kept = this.#kept;
    if (to < 0 || to >= kept.length || from === to) return;
    const pages = kept.map(({ page }) => page);
    pages.splice(to, 0, ...pages.splice(from, 1));
    const announcement = formatMessage(this.#text.moved, {
      page: String(kept[from]!.page),
      number: String(to + 1),
      total: String(kept.length),
    });
    this.#change(pages, announcement, () => {
      const item = this.#items()[to];
      item?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
      if (!action) return null;
      // At an end, the button that was pressed has nowhere left to go.
      return (
        item?.querySelector<HTMLElement>(`[data-cl-action="${action}"]:not(:disabled)`) ??
        item?.querySelector<HTMLElement>(
          ':is([data-cl-action="earlier"], [data-cl-action="later"]):not(:disabled)',
        ) ??
        null
      );
    });
  }

  #remove(index: number): void {
    const kept = this.#kept;
    const { page } = kept[index]!;
    this.#change(
      kept.filter((_, at) => at !== index).map((place) => place.page),
      formatMessage(this.#text.removed, { page: String(page) }),
      () => this.#items()[Math.min(index, kept.length - 2)]?.querySelector("button") ?? null,
    );
  }

  #add(page: number): void {
    const pages = this.#kept.map((place) => place.page);
    // Back where it was, before the next page that is kept.
    const next = pages.findIndex((kept) => kept > page);
    const at = next === -1 ? pages.length : next;
    this.#change(
      [...pages.slice(0, at), page, ...pages.slice(at)],
      formatMessage(this.#text.added, { page: String(page) }),
      () => {
        const item = this.#items()[at];
        item?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
        return item?.querySelector("button") ?? null;
      },
    );
  }

  #items(): HTMLElement[] {
    return [...this.root.querySelectorAll<HTMLElement>("[data-cl-kept]")];
  }

  #positions(): Map<Element, number> {
    return new Map(
      [...this.root.querySelectorAll("canvas")].map((canvas) => [
        canvas,
        canvas.getBoundingClientRect().left,
      ]),
    );
  }

  /** Slides each page from where it was. */
  #animate(before: ReadonlyMap<Element, number>): void {
    if (
      typeof matchMedia !== "function" ||
      !matchMedia("(prefers-reduced-motion: no-preference)").matches
    )
      return;
    for (const [canvas, left] of before) {
      const item = canvas.closest<HTMLElement>('[data-cl-part="pages-item"]');
      const moved = left - canvas.getBoundingClientRect().left;
      if (item && moved && typeof item.animate === "function")
        item.animate([{ translate: `${moved}px 0` }, { translate: "0 0" }], {
          duration: 200,
          easing: "cubic-bezier(0.2, 0, 0, 1)",
        });
    }
  }

  #grab(event: PointerEvent, from: number): void {
    if (event.button !== 0 || this.#stopDrag) return;
    // Nothing is selected, and a finger doesn't start a press of its own.
    event.preventDefault();
    this.#stopDrag = startPageDrag(event, {
      scroller: this.root.querySelector<HTMLElement>('[data-cl-part="pages-row"]')!,
      marker: this.root.querySelector<HTMLElement>('[data-cl-part="pages-marker"]')!,
      items: this.#items(),
      from,
      onDrop: (to) => this.#move(from, to),
      onEnd: () => {
        this.#stopDrag = undefined;
      },
    });
  }

  #button(icon: IconName, label: string, action: string, onClick: () => void, disabled = false) {
    return html`<button
      type="button"
      data-cl-part="pages-action"
      data-cl-action=${action}
      aria-label=${label}
      title=${label}
      ?disabled=${disabled || Boolean(this.options.disabled)}
      @click=${onClick}
    >${iconTemplate(icon, this.options.icons, undefined, 16)}</button>`;
  }

  /** A mouse can drag the page itself. A finger there scrolls, and drags by the handle. */
  #press(event: PointerEvent, from: number): void {
    if (event.pointerType === "touch" || event.button !== 0) return;
    const pressing = new AbortController();
    const { signal } = pressing;
    window.addEventListener(
      "pointermove",
      (moved) => {
        if (moved.pointerId !== event.pointerId || Math.abs(moved.clientX - event.clientX) < 6)
          return;
        pressing.abort();
        this.#grab(event, from);
      },
      { signal },
    );
    window.addEventListener("pointerup", () => pressing.abort(), { signal });
    window.addEventListener("pointercancel", () => pressing.abort(), { signal });
  }

  #thumbnail(
    place: Place,
    rotate: number,
    text: PageStripMessages,
    dragFrom?: number,
  ): TemplateResult {
    const selected = this.#selected ?? this.options.selected;
    return html`<button
      type="button"
      data-cl-part="pages-show"
      aria-label=${formatMessage(text.show, { page: String(place.page) })}
      aria-current=${place.page === selected ? "true" : nothing}
      ?disabled=${Boolean(this.options.disabled)}
      @pointerdown=${(event: PointerEvent) => {
        if (dragFrom !== undefined) this.#press(event, dragFrom);
      }}
      @click=${() => this.#select(place.page)}
    >${this.#sheet(place, rotate)}</button>`;
  }

  #keptItem(place: Place, index: number, total: number, text: PageStripMessages): TemplateResult {
    const { onPagesChange, rotate = 0, disabled } = this.options;
    const canMove = Boolean(onPagesChange) && !disabled && total > 1;
    const page = String(place.page);
    const label = (message: string) => formatMessage(message, { page });
    return html`<li data-cl-part="pages-item" data-cl-kept>
      ${this.#thumbnail(place, rotate, text, canMove ? index : undefined)}
      ${
        onPagesChange
          ? html`<div data-cl-part="pages-bar">
              ${this.#button("previousPage", label(text.earlier), "earlier", () => this.#move(index, index - 1, "earlier"), index === 0)}
              <span
                data-cl-part="pages-handle"
                title=${canMove ? label(text.move) : nothing}
                ?data-cl-disabled=${!canMove}
                @pointerdown=${(event: PointerEvent) => {
                  if (canMove) this.#grab(event, index);
                }}
              >${canMove ? iconTemplate("grip", this.options.icons, undefined, 14) : nothing}${place.page}</span>
              ${this.#button("nextPage", label(text.later), "later", () => this.#move(index, index + 1, "later"), index === total - 1)}
            </div>
            ${total > 1 ? this.#button("remove", label(text.remove), "remove", () => this.#remove(index)) : nothing}`
          : html`<div data-cl-part="pages-bar"><span>${place.page}</span></div>`
      }
    </li>`;
  }

  protected template(): TemplateResult {
    const text = this.#text;
    const { label, pages, onPagesChange } = this.options;
    const kept = this.#kept;
    if (this.#failed || (!kept.length && !this.options.src && !this.#document))
      return noticeTemplate({
        part: "pages-notice",
        tone: "error",
        message: text.failed,
        // Without a document to open, trying again would change nothing.
        action: this.#failed ? { label: text.retry, onClick: () => this.#retry() } : undefined,
      });
    if (!this.#document && !pages?.length)
      return noticeTemplate({
        part: "pages-notice",
        tone: "loading",
        message: text.loading,
        icons: this.options.icons,
      });
    const used = new Set(kept.map(({ page }) => page));
    const left = onPagesChange
      ? Array.from({ length: this.#document?.numPages ?? 0 }, (_, index) => index + 1)
          .filter((page) => !used.has(page))
          .map((page) => ({ id: `${page}:0`, page }))
      : [];
    return html`
      <div data-cl-part="pages-row">
        <ol data-cl-part="pages-list" aria-label=${label || text.label}>
          ${repeat(
            kept,
            ({ id }) => id,
            (place, index) => this.#keptItem(place, index, kept.length, text),
          )}
        </ol>
        ${
          left.length
            ? html`<ul data-cl-part="pages-list" data-cl-left aria-label=${text.leftOut}>
                ${repeat(
                  left,
                  ({ id }) => id,
                  (place) => html`<li data-cl-part="pages-item">
                    ${this.#thumbnail(place, 0, text)}
                    <div data-cl-part="pages-bar"><span>${place.page}</span></div>
                    ${this.#button("add", formatMessage(text.add, { page: String(place.page) }), "add", () => this.#add(place.page))}
                  </li>`,
                )}
              </ul>`
            : nothing
        }
      </div>
      <div data-cl-part="pages-marker" hidden></div>
      <p data-cl-part="sr" role="status">${this.#announcement}</p>
    `;
  }
}

/** Makes an element a PDF's pages, to pick from, put in order and leave out. */
export const createPageStrip = (root: HTMLElement, options: PageStripOptions): PageStripWidget =>
  new PageStrip(root, options).mount();

/** The pages as the strip first shows them, for a server to send: they're drawn in the browser. */
export const renderPageStripPreview = (options: PageStripOptions): string =>
  new PageStrip(ServerRoot.element(), options).html();
