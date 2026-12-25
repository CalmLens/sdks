// What every binding's `CalmLensImage` does with an image whose asset is still being moderated: the
// CDN refuses it, so its blurred placeholder stays and the image is loaded once it may be seen. On the
// page that uploaded it, the file it was uploaded from shows meanwhile.

import type { ImageView } from "./Image";
import {
  decodePlaceholderHash,
  onUploadedImage,
  releaseUploadedFile,
  uploadedImageOf,
} from "./PlaceholderHash";

const FIRST_WAIT_MS = 1_000;
/** Each wait is this much longer, so an image shows soon after it's allowed, however long that took. */
const WAIT_GROWTH = 1.25;
const LONGEST_WAIT_MS = 5_000;
const GIVE_UP_AFTER_MS = 5 * 60_000;
/** Shown until the placeholder is ready, rather than the browser's broken image. */
const EMPTY_IMAGE =
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

interface PendingInfo {
  availability?: string;
  moderationPending?: boolean;
  content?: { width?: number | null; height?: number | null; preview?: { thumbhash?: string } };
}

export class PendingImage {
  #current?: { src: string; stop: AbortController; waiting: boolean };
  /** One that isn't being moderated, or not any more as far as we'll wait: its next failure is final. */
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
    let hasThumbhash = false;
    let wasPending = false;
    let isAvailable = false;
    let fileUrl: string | undefined;
    let fileFailed = false;
    const { blurOf, placeholderUrl, unchanged } = view;
    const showPlaceholder = () => {
      if (signal.aborted) return;
      const uploaded = blurOf ? uploadedImageOf(blurOf) : undefined;
      // An image uploaded from here shows at once; any other once CalmLens says it's on its way.
      if (uploaded) current.waiting = true;
      if (!current.waiting) return;
      if (unchanged && uploaded?.file && !fileFailed)
        fileUrl ??= URL.createObjectURL(uploaded.file);
      const next =
        (fileFailed ? undefined : fileUrl) ??
        decodePlaceholderHash(uploaded?.hash) ??
        // CalmLens makes its own while the asset is moderated, so it can come a moment later.
        (!blurOf || hasThumbhash ? placeholderUrl : undefined) ??
        EMPTY_IMAGE;
      if (next === shown) return;
      shown = next;
      image.removeAttribute("srcset");
      image.setAttribute("src", next);
    };
    // A page's content security policy can refuse `blob:` images.
    const handleError = () => {
      if (!fileUrl || shown !== fileUrl) return;
      fileFailed = true;
      showPlaceholder();
    };
    const stopListening = onUploadedImage(showPlaceholder);
    image.addEventListener("error", handleError);
    const finish = () => {
      stopListening();
      image.removeEventListener("error", handleError);
      // An image that has loaded keeps its picture
      if (fileUrl) URL.revokeObjectURL(fileUrl);
    };
    signal.addEventListener("abort", finish, { once: true });
    showPlaceholder();
    for (let wait = FIRST_WAIT_MS; ; wait = Math.min(wait * WAIT_GROWTH, LONGEST_WAIT_MS)) {
      const info = await readInfo(view.infoUrl, signal);
      if (signal.aborted) return;
      if (!info?.moderationPending) {
        // It can have been allowed since it was refused.
        isAvailable = info?.availability === "available";
        if (isAvailable) current.waiting = true;
        if (info && blurOf) releaseUploadedFile(blurOf);
        break;
      }
      if (Date.now() > giveUpAt) {
        this.#gaveUpOn = view.src;
        break;
      }
      wasPending = true;
      current.waiting = true;
      const { width, height, preview } = info.content ?? {};
      // Its space is kept meanwhile, as the image's own size would once it loads.
      if (!view.width && !view.height && width && height && !reserved.length) {
        reserved = ["width", "height"];
        image.setAttribute("width", String(width));
        image.setAttribute("height", String(height));
      }
      hasThumbhash = Boolean(preview?.thumbhash);
      showPlaceholder();
      await new Promise((resolve) => setTimeout(resolve, wait));
      if (signal.aborted) return;
    }
    if (!current.waiting) return finish();
    // The file stays until the image is here, rather than the blur showing between them.
    if (fileUrl && shown === fileUrl && (wasPending || isAvailable)) {
      await preload(image, view);
      if (signal.aborted) return;
    }
    if (!wasPending) this.#gaveUpOn = view.src;
    // Allowed, it loads; refused, it fails once more and is reported as any image is.
    for (const name of reserved) image.removeAttribute(name);
    current.waiting = false;
    if (view.srcSet) image.setAttribute("srcset", view.srcSet);
    image.setAttribute("src", view.src);
    finish();
  }
}

/** Loads what an `<img>` is about to show, at the size it will pick, or finds that it can't. */
const preload = async (image: HTMLImageElement, view: ImageView): Promise<void> => {
  const next = new Image();
  if (view.srcSet) {
    // `auto` only works in the page
    const { width } = image.getBoundingClientRect();
    next.sizes = image.sizes.startsWith("auto") && width ? `${width}px` : image.sizes;
    next.srcset = view.srcSet;
  }
  next.src = view.src;
  await next.decode().catch(() => {});
};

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
