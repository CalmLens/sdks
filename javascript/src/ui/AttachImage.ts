// The image widget on an element that is already on a page: `<calmlens-image>` renders through it, and
// it suits an editor or a page made of plain HTML, where there is no component to render.

import { setNumberAttr, setStringAttr } from "./ElementUtils";
import {
  getImageView,
  IMAGE_PLACEHOLDER_PROPERTY,
  type ImageOptions,
  placeholderCssValue,
} from "./Image";
import { hasFailed, PendingImage } from "./PendingImage";

export interface AttachImageOptions extends ImageOptions {
  /** The image has loaded; its placeholder doesn't count. */
  onLoad?: () => void;
  /** The image was refused or couldn't be loaded, as it is at first while it's being moderated. */
  onError?: () => void;
}

export interface AttachedImage {
  /** The `<img>` that shows the asset: the one you gave, or the one in your element's place. */
  readonly image: HTMLImageElement;
  /** Shows another image, or this one with other options. */
  update(options: AttachImageOptions): void;
  /**
   * Stops waiting for the image and listening to it. An element that was swapped out goes back;
   * an `<img>` you gave keeps what it shows.
   */
  destroy(): void;
}

/** What an `<img>` takes from the element it stands in for, so the page's own CSS still applies. */
const KEPT_ATTRIBUTES = ["id", "class", "style"];

/**
 * Shows an asset in place of an element on the page, as `CalmLensImage` does: its `srcset`, lazy
 * loading and, while the asset is being moderated, its blurred placeholder until it may be seen.
 *
 * An `<img>` is used as it is. Any other element is swapped for one with its `id`, `class` and
 * `style`, and put back by `destroy`. The blur behind an image that is loading comes from
 * `calmlens/styles.css`, for an `<img>` with `data-cl-widget="image"`, which a new one has. Browser
 * only.
 */
export const attachImage = (
  element: Element,
  initialOptions: AttachImageOptions,
): AttachedImage => {
  const swapped = element.localName !== "img";
  const image = swapped
    ? element.ownerDocument.createElement("img")
    : (element as HTMLImageElement);
  if (swapped) {
    image.setAttribute("data-cl-widget", "image");
    for (const name of KEPT_ATTRIBUTES) setStringAttr(image, name, element.getAttribute(name));
  }
  const pending = new PendingImage();
  let options = initialOptions;
  let view = getImageView(options);

  const render = () => {
    // `loading` and `sizes` go before `srcset` and `src`, so a lazy image isn't fetched eagerly.
    setStringAttr(image, "loading", view.loading);
    setStringAttr(image, "decoding", view.decoding);
    setStringAttr(image, "fetchpriority", view.fetchPriority);
    setNumberAttr(image, "width", view.width);
    setNumberAttr(image, "height", view.height);
    setStringAttr(image, "alt", options.alt);
    setStringAttr(image, "sizes", view.sizes);
    if (!pending.waiting) {
      if (image.getAttribute("src") !== view.src) delete image.dataset.clLoaded;
      setStringAttr(image, "srcset", view.srcSet);
      setStringAttr(image, "src", view.src);
    }
    if (view.placeholderUrl) {
      image.style.setProperty(IMAGE_PLACEHOLDER_PROPERTY, placeholderCssValue(view.placeholderUrl));
    } else image.style.removeProperty(IMAGE_PLACEHOLDER_PROPERTY);
    if (!pending.waiting && image.complete && image.naturalWidth > 0) image.dataset.clLoaded = "";
  };

  const handleLoad = () => {
    if (pending.waiting) return;
    image.dataset.clLoaded = "";
    options.onLoad?.();
  };
  const handleError = () => {
    if (pending.waiting) return;
    pending.failed(image, view);
    options.onError?.();
  };

  image.addEventListener("load", handleLoad);
  image.addEventListener("error", handleError);
  // One that already shows this image may have been refused before anything listened
  const refused = image.getAttribute("src") === view.src && hasFailed(image);
  render();
  if (swapped) element.replaceWith(image);
  if (refused) pending.failed(image, view);

  return {
    image,
    update(next) {
      const nextView = getImageView(next);
      if (nextView.src !== view.src) pending.stop();
      options = next;
      view = nextView;
      render();
    },
    destroy() {
      pending.stop();
      image.removeEventListener("load", handleLoad);
      image.removeEventListener("error", handleError);
      if (swapped) image.replaceWith(element);
    },
  };
};
