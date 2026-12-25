// What every binding's `CalmLensImage` does with an image whose asset is still being moderated: the
// CDN refuses it, so its blurred placeholder stays and the image is loaded once it may be seen.

import type { ImageView } from "./Image";

const FIRST_WAIT_MS = 1_000;
const LONGEST_WAIT_MS = 10_000;
const GIVE_UP_AFTER_MS = 5 * 60_000;
/** Shown until the placeholder is ready, rather than the browser's broken image. */
const EMPTY_IMAGE =
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

interface PendingInfo {
  moderationPending?: boolean;
  content?: { width?: number | null; height?: number | null; preview?: { thumbhash?: string } };
}

export class PendingImage {
  #current?: { src: string; stop: AbortController; waiting: boolean };
  #gaveUpOn?: string;

  /** Whether the `<img>` shows a placeholder, whose own `load` and `error` say nothing. */
  get waiting(): boolean {
    return this.#current?.waiting ?? false;
  }

  /** The image failed to load: if that's because its asset is being moderated, waits for it. */
  failed(image: HTMLImageElement, view: ImageView): void {
    if (this.#current?.src === view.src || this.#gaveUpOn === view.src) return;
    this.stop();
    const current = { src: view.src, stop: new AbortController(), waiting: false };
    this.#current = current;
    void this.#wait(image, view, current).finally(() => {
      if (this.#current === current) this.#current = undefined;
    });
  }

  /** Call when the image changes or goes. */
  stop(): void {
    this.#current?.stop.abort();
    this.#current = undefined;
  }

  async #wait(
    image: HTMLImageElement,
    view: ImageView,
    current: { stop: AbortController; waiting: boolean },
  ): Promise<void> {
    const { signal } = current.stop;
    const giveUpAt = Date.now() + GIVE_UP_AFTER_MS;
    let reserved: string[] = [];
    let shown: string | undefined;
    for (let wait = FIRST_WAIT_MS; ; wait = Math.min(wait * 1.5, LONGEST_WAIT_MS)) {
      const info = await readInfo(view.infoUrl, signal);
      if (signal.aborted) return;
      if (!info?.moderationPending) break;
      if (Date.now() > giveUpAt) {
        this.#gaveUpOn = view.src;
        break;
      }
      current.waiting = true;
      const { width, height, preview } = info.content ?? {};
      // Its space is kept meanwhile, as the image's own size would once it loads.
      if (!view.width && !view.height && width && height && !reserved.length) {
        reserved = ["width", "height"];
        image.setAttribute("width", String(width));
        image.setAttribute("height", String(height));
      }
      // The placeholder is made while the asset is moderated, so it can come a moment later.
      const placeholder =
        view.placeholderUrl && preview?.thumbhash ? view.placeholderUrl : undefined;
      const next = placeholder ?? EMPTY_IMAGE;
      if (next !== shown) {
        shown = next;
        image.removeAttribute("srcset");
        image.setAttribute("src", next);
      }
      await new Promise((resolve) => setTimeout(resolve, wait));
      if (signal.aborted) return;
    }
    if (!current.waiting) return;
    // Allowed, it loads; refused, it fails once more and is reported as any image is.
    for (const name of reserved) image.removeAttribute(name);
    current.waiting = false;
    if (view.srcSet) image.setAttribute("srcset", view.srcSet);
    image.setAttribute("src", view.src);
  }
}

/** Whether an image has already failed to load, for one whose `error` no listener heard. */
export const hasFailed = (image: HTMLImageElement): boolean =>
  image.complete && image.naturalWidth === 0 && Boolean(image.currentSrc);

const readInfo = async (url: string, signal: AbortSignal): Promise<PendingInfo | undefined> => {
  try {
    const response = await fetch(url, { signal, cache: "no-store" });
    return response.ok ? ((await response.json()) as PendingInfo) : undefined;
  } catch {
    return undefined;
  }
};
