// The image widget itself, on an `<img>`: `<calmlens-image>` renders through it, and `imageWidget` is
// how `attach` shows one with no element around it, so the page's own image CSS applies.

import type { AttachableWidget } from "./Attach";
import { dispatchElementEvent, setNumberAttr, setStringAttr } from "./ElementUtils";
import { escapeHtml } from "./EscapeHtml";
import {
  getImageView,
  IMAGE_PLACEHOLDER_PROPERTY,
  type ImageOptions,
  placeholderCssValue,
} from "./Image";
import { hasFailed, PendingImage } from "./PendingImage";

export interface MountImageOptions extends ImageOptions {
  /** The image has loaded; its placeholder doesn't count. */
  onLoad?: () => void;
  /** The image was refused or couldn't be loaded, as it is at first while it's being moderated. */
  onError?: () => void;
}

/** Whether the `<img>` came with this image in it, as from a server. */
const hasLoaded = (image: HTMLImageElement, view: { src: string }) =>
  image.getAttribute("src") === view.src && image.complete && image.naturalWidth > 0;

export interface MountedImage {
  /** Shows another image, or this one with other options. */
  update(options: MountImageOptions): void;
  /** Stops waiting for the image and listening to it. */
  destroy(): void;
}

/** Shows an asset in an `<img>`, waiting for one that is being moderated. */
export const mountImage = (
  image: HTMLImageElement,
  initialOptions: MountImageOptions,
): MountedImage => {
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
  if (!hasLoaded(image, view)) pending.begin(image, view);
  render();
  if (refused) pending.failed(image, view);

  return {
    update(next) {
      const nextView = getImageView(next);
      const isOther = nextView.src !== view.src;
      options = next;
      view = nextView;
      if (isOther) {
        pending.stop();
        pending.begin(image, view);
      }
      render();
    },
    destroy() {
      pending.stop();
      image.removeEventListener("load", handleLoad);
      image.removeEventListener("error", handleError);
    },
  };
};

/** What the widget sets, in an order that doesn't fetch a lazy image eagerly. */
const OWN_ATTRIBUTES = [
  "loading",
  "decoding",
  "fetchpriority",
  "width",
  "height",
  "alt",
  "sizes",
  "srcset",
  "src",
  "data-cl-loaded",
];

/**
 * A responsive image, as `CalmLensImage` shows it. It dispatches `calmlens-load` and
 * `calmlens-error`. The blur behind an image that is loading comes from `calmlens/styles.css`, for
 * an `<img>` with `data-cl-widget="image"`, which all but one of your own have.
 */
export const imageWidget: AttachableWidget<ImageOptions, HTMLImageElement> = {
  name: "image",
  create: () => {
    const image = document.createElement("img");
    image.setAttribute("data-cl-widget", "image");
    return image;
  },
  reuses: (element) => element.localName === "img",
  mount: (image, initialOptions, place) => {
    const before = OWN_ATTRIBUTES.map((name) => [name, image.getAttribute(name)] as const);
    const placeholder = image.style.getPropertyValue(IMAGE_PLACEHOLDER_PROPERTY);
    let options = initialOptions;
    const withEvents = (): MountImageOptions => ({
      ...options,
      onLoad: () => dispatchElementEvent(image, "calmlens-load"),
      onError: () => dispatchElementEvent(image, "calmlens-error"),
    });
    const mounted = mountImage(image, withEvents());
    place();
    return {
      update: (changes) => {
        options = { ...options, ...changes };
        mounted.update(withEvents());
      },
      destroy: () => {
        mounted.destroy();
        for (const [name, value] of before) setStringAttr(image, name, value);
        if (placeholder) image.style.setProperty(IMAGE_PLACEHOLDER_PROPERTY, placeholder);
        else image.style.removeProperty(IMAGE_PLACEHOLDER_PROPERTY);
        if (!image.getAttribute("style")) image.removeAttribute("style");
      },
    };
  },
  render: (options, attributes) => {
    const view = getImageView(options);
    const values = {
      loading: view.loading,
      decoding: view.decoding,
      fetchpriority: view.fetchPriority,
      width: view.width,
      height: view.height,
      alt: options.alt,
      sizes: view.sizes,
      srcset: view.srcSet,
      src: view.src,
    };
    const own = Object.entries(values)
      .filter(([, value]) => value !== undefined)
      .map(([name, value]) => ` ${name}="${escapeHtml(value as string | number)}"`)
      .join("");
    const placeholder = view.placeholderUrl
      ? ` style="${escapeHtml(`${IMAGE_PLACEHOLDER_PROPERTY}: ${placeholderCssValue(view.placeholderUrl)};`)}`
      : undefined;
    // Beside a `style` of your own, as an element takes only one.
    const given = placeholder && attributes.replace(/ style="/, () => `${placeholder} `);
    const rest = given && given === attributes ? `${attributes}${placeholder}"` : given;
    return `<img data-cl-widget="image"${own}${rest ?? attributes}>`;
  },
};
