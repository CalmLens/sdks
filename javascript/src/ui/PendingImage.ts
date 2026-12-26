// What every binding's `CalmLensImage` does with an image whose asset is still being moderated: the
// CDN refuses it, so its blurred placeholder stays and the image is loaded once it may be seen. On the
// page that uploaded it, the file it was uploaded from shows meanwhile.

import type { ImageView } from "./Image";
import {
  decodePlaceholderHash,
  onUploadedImage,
  releaseUploadedFile,
  type StandIn,
  uploadedImageOf,
} from "./PlaceholderHash";
import { standInFor } from "./StandIn";

const FIRST_WAIT_MS = 1_000;
/** Each wait is this much longer, so an image shows soon after it's allowed, however long that took. */
const WAIT_GROWTH = 1.25;
const LONGEST_WAIT_MS = 5_000;
const GIVE_UP_AFTER_MS = 5 * 60_000;
/** How long an image uploaded from here can be neither available nor moderated. */
const SETTLE_WITHIN_MS = 60_000;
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
  #stopListening?: () => void;
  readonly #onRefused?: () => void;

  /** `onRefused` is called for an image that failed with nothing to wait for, once that's known. */
  constructor(onRefused?: () => void) {
    this.#onRefused = onRefused;
  }

  /** Whether the `<img>` shows a placeholder, whose own `load` and `error` say nothing. */
  get waiting(): boolean {
    return this.#current?.waiting ?? false;
  }

  /**
   * Call once an `<img>` is to show an image. One uploaded from here shows its file at once, or its
   * blur, rather than nothing until the CDN has answered.
   */
  begin(image: HTMLImageElement, view: ImageView): void {
    const { blurOf } = view;
    delete image.dataset.clStandIn;
    if (!blurOf) return;
    const showFile = () => {
      if (!uploadedImageOf(blurOf)) return false;
      this.#stopListening?.();
      this.failed(image, view);
      return true;
    };
    if (showFile()) return;
    // Its upload can end just after the image is there
    this.#stopListening = onUploadedImage(() => {
      if (!isShown(image)) showFile();
    });
  }

  /** The image failed to load: if that's because its asset is being moderated, waits for it. */
  failed(image: HTMLImageElement, view: ImageView): void {
    if (this.#current?.src === view.src) return;
    if (this.#gaveUpOn === view.src) {
      this.#onRefused?.();
      return;
    }
    this.stop();
    const current = { src: view.src, stop: new AbortController(), waiting: false };
    this.#current = current;
    void this.#wait(image, view, current).finally(() => {
      if (this.#current === current) this.#current = undefined;
    });
  }

  /** Call when the image changes or goes. */
  stop(): void {
    this.#stopListening?.();
    this.#stopListening = undefined;
    this.#current?.stop.abort();
    this.#current = undefined;
  }

  async #wait(
    image: HTMLImageElement,
    view: ImageView,
    current: { stop: AbortController; waiting: boolean },
  ): Promise<void> {
    const { signal } = current.stop;
    const startedAt = Date.now();
    let reserved: string[] = [];
    let shown: string | undefined;
    let hasThumbhash = false;
    let wasPending = false;
    let standIn: StandIn | undefined;
    let fileFailed = false;
    const { blurOf, placeholderUrl, localTransform } = view;
    const showPlaceholder = () => {
      if (signal.aborted) return;
      const uploaded = blurOf ? uploadedImageOf(blurOf) : undefined;
      // An image uploaded from here shows at once; any other once CalmLens says it's on its way.
      if (uploaded) current.waiting = true;
      if (!current.waiting) return;
      if (localTransform && uploaded) standIn ??= standInFor(uploaded, localTransform);
      const fileUrl = standIn?.url;
      const next =
        (fileFailed ? undefined : fileUrl) ??
        decodePlaceholderHash(uploaded?.hash) ??
        // CalmLens makes its own while the asset is moderated, so it can come a moment later.
        (!blurOf || hasThumbhash ? placeholderUrl : undefined) ??
        EMPTY_IMAGE;
      if (next === shown) return;
      shown = next;
      // The file is the image, so nothing shows behind it
      if (next === fileUrl) {
        image.dataset.clLoaded = "";
        image.dataset.clStandIn = "";
      } else {
        delete image.dataset.clLoaded;
        delete image.dataset.clStandIn;
      }
      // Already decoded, so it can be in the image's first frame
      image.setAttribute("decoding", "sync");
      // Laid out by `sizes`, as the image itself will be. A `srcset` shows a frame or two later than
      // a `src` the browser already has, so only an image that takes its size from it gets one.
      if (standIn && next === fileUrl && view.sizes && !hasSetSize(image, view))
        image.setAttribute("srcset", `${next} ${standIn.width}w`);
      else image.removeAttribute("srcset");
      image.setAttribute("src", next);
    };
    // A page's content security policy can refuse `blob:` images.
    const handleError = () => {
      if (!standIn || shown !== standIn.url) return;
      // What it showed before can still be reporting its own failure, with the file yet to load
      if (!image.complete || isShown(image)) return;
      fileFailed = true;
      showPlaceholder();
    };
    const stopListening = onUploadedImage(showPlaceholder);
    image.addEventListener("error", handleError);
    const finish = () => {
      stopListening();
      image.removeEventListener("error", handleError);
    };
    signal.addEventListener("abort", finish, { once: true });
    showPlaceholder();
    for (let wait = FIRST_WAIT_MS; ; wait = Math.min(wait * WAIT_GROWTH, LONGEST_WAIT_MS)) {
      const info = await readInfo(view.infoUrl, signal);
      if (signal.aborted) return;
      const waited = Date.now() - startedAt;
      if (info !== "refused" && info?.moderationPending) {
        if (waited > GIVE_UP_AFTER_MS) {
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
      } else {
        const isAvailable = info !== "refused" && info?.availability === "available";
        // It can have been allowed since it was refused.
        if (isAvailable) current.waiting = true;
        const isUpload = Boolean(blurOf && uploadedImageOf(blurOf));
        // What shows stays until the image is here, with nothing between them. With no answer, the
        // image itself says whether it may be seen.
        const isReady =
          isUpload && (isAvailable || wasPending || !info)
            ? await preload(image, view)
            : isAvailable;
        if (signal.aborted) return;
        // An upload that is still ending is neither available nor moderated yet, and a request can
        // fail: what was uploaded from here is given the time.
        const isSettling = isUpload && info !== "refused" && waited < SETTLE_WITHIN_MS;
        if (isReady || !isSettling) {
          if (info && !isAvailable && !isReady && blurOf) releaseUploadedFile(blurOf);
          if (!wasPending) this.#gaveUpOn = view.src;
          break;
        }
      }
      await new Promise((resolve) => setTimeout(resolve, wait));
      if (signal.aborted) return;
    }
    finish();
    if (!current.waiting) {
      this.#onRefused?.();
      return;
    }
    // Allowed, it loads; refused, it fails once more and is reported as any image is.
    for (const name of reserved) image.removeAttribute(name);
    current.waiting = false;
    image.setAttribute("decoding", view.decoding);
    if (view.srcSet) image.setAttribute("srcset", view.srcSet);
    image.setAttribute("src", view.src);
  }
}

/** Loads what an `<img>` is about to show, at the size it will pick; false if it can't. */
const preload = async (image: HTMLImageElement, view: ImageView): Promise<boolean> => {
  const next = new Image();
  if (view.srcSet) {
    // `auto` only works in the page
    const { width } = image.getBoundingClientRect();
    next.sizes = image.sizes.startsWith("auto") && width ? `${width}px` : image.sizes;
    next.srcset = view.srcSet;
  }
  next.src = view.src;
  try {
    await next.decode();
    return true;
  } catch {
    return false;
  }
};

/** Whether the page sets an `<img>`'s size, whatever it shows. */
const hasSetSize = (image: HTMLImageElement, view: ImageView): boolean => {
  if (view.width && view.height) return true;
  // Not in every browser; without it, the size is taken not to be set
  const styles = image.computedStyleMap?.();
  return ["width", "height"].every((side) => (styles?.get(side) ?? "auto").toString() !== "auto");
};

const isShown = (image: HTMLImageElement): boolean => image.complete && image.naturalWidth > 0;

/** Whether an image has already failed to load, for one whose `error` no listener heard. */
export const hasFailed = (image: HTMLImageElement): boolean =>
  image.complete && image.naturalWidth === 0 && Boolean(image.currentSrc);

/** Calls back if an image had already failed to load before anything listened for its `error`. */
export const adoptFailure = (image: HTMLImageElement | null | undefined, onFailed: () => void) => {
  if (!image || !hasFailed(image)) return;
  const src = image.currentSrc;
  // A lazy image that has yet to load looks the same
  void image.decode().catch(() => {
    if (image.isConnected && image.currentSrc === src) onFailed();
  });
};

/** `undefined` if there was no answer. */
const readInfo = async (
  url: string,
  signal: AbortSignal,
): Promise<PendingInfo | "refused" | undefined> => {
  try {
    const response = await fetch(url, { signal, cache: "no-store" });
    if (response.ok) return (await response.json()) as PendingInfo;
    return response.status < 500 ? "refused" : undefined;
  } catch {
    return undefined;
  }
};
