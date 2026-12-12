// `<calmlens-image>`, `<calmlens-video>` and `<calmlens-media-picker>`: the responsive image, the
// streaming video player and the media picker as web components. They render into the page (no
// shadow DOM), so the stylesheet and your own CSS apply.

import type { ViewerClaims } from "../client/CalmLensTypes";
import type { WidgetIcons } from "../ui/Icons";
import {
  getImageView,
  IMAGE_PLACEHOLDER_PROPERTY,
  type ImageOptions,
  placeholderCssValue,
} from "../ui/Image";
import { MediaStreamPlayer } from "../ui/MediaStream";
import type { CalmLensMessages } from "../ui/Messages";
import type { PickedAsset, PickerFetch, PickerPage, PickerTokenSource } from "../ui/picker/Api";
import { createMediaPicker, type MediaPicker, type MediaPickerOptions } from "../ui/picker/Widget";
import type { SiteTheme } from "../ui/SiteTheme";
import { getVideoView } from "../ui/Video";

const BaseElement = (
  typeof HTMLElement === "undefined" ? class {} : HTMLElement
) as typeof HTMLElement;

const numberAttribute = (element: Element, name: string) => {
  const value = element.getAttribute(name);
  return value === null || value === "" ? undefined : Number(value);
};

const claimsAttribute = (element: Element): ViewerClaims | undefined => {
  const raw = element.getAttribute("viewer-claims");
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as ViewerClaims;
  } catch {
    return undefined;
  }
};

const upgradeProperties = (element: HTMLElement, names: string[]) => {
  const record = element as unknown as Record<string, unknown>;
  for (const name of names) {
    if (!Object.hasOwn(element, name)) continue;
    const value = record[name];
    delete record[name];
    record[name] = value;
  }
};

/** Sets an attribute, or removes it for `undefined`. */
const setAttribute = (element: Element, name: string, value: string | number | undefined) => {
  if (value === undefined) element.removeAttribute(name);
  else if (element.getAttribute(name) !== String(value)) element.setAttribute(name, String(value));
};

/**
 * `<calmlens-image src="…" alt="…">` renders a responsive `<img>` for an asset URL: `srcset` at
 * several widths through the CDN's transforms, lazy loading and a blurred placeholder while it
 * loads. Attributes: `src`, `alt`, `widths` (comma-separated), `sizes`, `lens`, `transform`,
 * `width`, `height`, `eager`, `fetch-priority`, `placeholder` (`blur`, `none`, a ThumbHash or a
 * URL) and `viewer-claims` (JSON). Dispatches `calmlens-load` and `calmlens-error`.
 */
export class CalmLensImageElement extends BaseElement {
  static observedAttributes = [
    "src",
    "alt",
    "widths",
    "sizes",
    "lens",
    "transform",
    "width",
    "height",
    "eager",
    "fetch-priority",
    "placeholder",
    "viewer-claims",
  ];

  #image?: HTMLImageElement;

  connectedCallback() {
    this.classList.add("calmlens-image-host");
    this.style.display ||= "contents";
    this.#render();
  }

  attributeChangedCallback() {
    this.#render();
  }

  #render() {
    if (!this.isConnected) return;
    const src = this.getAttribute("src");
    if (!src) {
      this.replaceChildren();
      this.#image = undefined;
      return;
    }
    const view = getImageView({
      src,
      alt: this.getAttribute("alt") ?? "",
      widths: this.getAttribute("widths")
        ?.split(",")
        .map((width) => Number(width.trim()))
        .filter(Boolean),
      sizes: this.getAttribute("sizes") ?? undefined,
      lens: this.getAttribute("lens") ?? undefined,
      transform: this.getAttribute("transform") ?? undefined,
      width: numberAttribute(this, "width"),
      height: numberAttribute(this, "height"),
      eager: this.hasAttribute("eager"),
      fetchPriority:
        (this.getAttribute("fetch-priority") as ImageOptions["fetchPriority"]) ?? undefined,
      placeholder: this.getAttribute("placeholder") ?? undefined,
      viewerClaims: claimsAttribute(this),
    });
    let image = this.#image;
    if (!image) {
      image = document.createElement("img");
      image.className = "calmlens-image";
      image.addEventListener("load", () => {
        image!.dataset.loaded = "";
        this.dispatchEvent(new CustomEvent("calmlens-load", { bubbles: true }));
      });
      image.addEventListener("error", () =>
        this.dispatchEvent(new CustomEvent("calmlens-error", { bubbles: true })),
      );
      this.#image = image;
      this.replaceChildren(image);
    }
    // `loading` and `sizes` go before `srcset` and `src`, so a lazy image isn't fetched eagerly.
    setAttribute(image, "loading", view.loading);
    setAttribute(image, "decoding", view.decoding);
    setAttribute(image, "fetchpriority", view.fetchPriority);
    setAttribute(image, "width", view.width);
    setAttribute(image, "height", view.height);
    setAttribute(image, "alt", this.getAttribute("alt") ?? "");
    setAttribute(image, "sizes", view.sizes);
    if (image.getAttribute("src") !== view.src) delete image.dataset.loaded;
    setAttribute(image, "srcset", view.srcSet);
    setAttribute(image, "src", view.src);
    if (view.placeholderUrl) {
      image.style.setProperty(IMAGE_PLACEHOLDER_PROPERTY, placeholderCssValue(view.placeholderUrl));
    } else image.style.removeProperty(IMAGE_PLACEHOLDER_PROPERTY);
    if (image.complete && image.naturalWidth > 0) image.dataset.loaded = "";
  }
}

/**
 * `<calmlens-video src="…">` plays a video asset: its adaptive (HLS) stream where there is one,
 * otherwise its rendered file, with its preview still as the poster and its captions as a
 * `<track>`. Attributes: `src`, `poster` (a URL, or `none`), `lens`, `no-stream`, `no-captions`,
 * `no-controls`, `autoplay`, `muted`, `loop`, `width`, `height`, `label` and `viewer-claims`
 * (JSON). Properties: `messages`. The inner `<video>` is `element.video`.
 */
export class CalmLensVideoElement extends BaseElement {
  static observedAttributes = [
    "src",
    "poster",
    "lens",
    "no-stream",
    "no-captions",
    "no-controls",
    "autoplay",
    "muted",
    "loop",
    "width",
    "height",
    "label",
    "viewer-claims",
  ];

  #video?: HTMLVideoElement;
  #track?: HTMLTrackElement;
  #messages?: Partial<CalmLensMessages>;
  #streams = new MediaStreamPlayer(() => false);

  /** Replaces the element's text, such as the captions track's label (`captions`). */
  get messages(): Partial<CalmLensMessages> | undefined {
    return this.#messages;
  }
  set messages(value: Partial<CalmLensMessages> | undefined) {
    this.#messages = value;
    this.#render();
  }

  /** The `<video>` the element plays in, for its media API. */
  get video(): HTMLVideoElement | undefined {
    return this.#video;
  }

  connectedCallback() {
    this.style.display ||= "contents";
    this.#render();
  }

  disconnectedCallback() {
    this.#streams.stop();
  }

  attributeChangedCallback() {
    this.#render();
  }

  #render() {
    if (!this.isConnected) return;
    const src = this.getAttribute("src");
    if (!src) {
      this.#streams.stop();
      this.replaceChildren();
      this.#video = undefined;
      this.#track = undefined;
      return;
    }
    const poster = this.getAttribute("poster");
    const view = getVideoView({
      src,
      poster: poster === "none" ? false : (poster ?? undefined),
      lens: this.getAttribute("lens") ?? undefined,
      stream: !this.hasAttribute("no-stream"),
      captions: !this.hasAttribute("no-captions"),
      messages: this.#messages,
      viewerClaims: claimsAttribute(this),
    });
    let video = this.#video;
    if (!video) {
      video = document.createElement("video");
      video.className = "calmlens-video";
      video.playsInline = true;
      video.preload = "metadata";
      video.addEventListener("error", () => this.#streams.recover(video!));
      this.#video = video;
      this.replaceChildren(video);
    }
    video.controls = !this.hasAttribute("no-controls");
    video.autoplay = this.hasAttribute("autoplay");
    // `muted` is a property; the attribute only sets its default.
    video.muted = this.hasAttribute("muted");
    video.defaultMuted = video.muted;
    video.loop = this.hasAttribute("loop");
    setAttribute(video, "width", numberAttribute(this, "width"));
    setAttribute(video, "height", numberAttribute(this, "height"));
    setAttribute(video, "aria-label", this.getAttribute("label") ?? undefined);
    setAttribute(video, "poster", view.poster);
    // The captions come from the CDN, another origin: a track loads only through CORS.
    setAttribute(video, "crossorigin", view.captions ? "anonymous" : undefined);
    if (view.captions) {
      if (!this.#track) {
        this.#track = document.createElement("track");
        this.#track.kind = "captions";
        this.#track.default = true;
        video.append(this.#track);
      }
      setAttribute(this.#track, "src", view.captions.src);
      setAttribute(this.#track, "label", view.captions.label);
    } else {
      this.#track?.remove();
      this.#track = undefined;
    }
    // A stream sets the element's source itself; without one the file plays.
    if (!view.stream && video.getAttribute("src") !== view.src) video.src = view.src;
    this.#streams.update(video, view);
  }
}

/**
 * `<calmlens-media-picker project="proj_…" token-url="/api/picker-token">` lists a project's folders
 * and assets for your users to choose from, and dispatches `calmlens-select` with the chosen
 * assets (`{ id, url, … }[]`). Attributes: `project`, `token`, `token-url`, `multiple`,
 * `max-selected`, `accept`, `folder` and `base-url`. Properties: `getToken`, `messages`, `theme`,
 * `fetch` and `selected`. Also dispatches `calmlens-cancel` (from the cancel button, shown when
 * `cancelable` is set) and `calmlens-selection-change`.
 */
export class CalmLensMediaPickerElement extends BaseElement {
  static observedAttributes = [
    "project",
    "token",
    "token-url",
    "multiple",
    "max-selected",
    "accept",
    "folder",
    "base-url",
    "cancelable",
  ];

  #picker?: MediaPicker;
  /** Set before connection. The first mount consumes this page. */
  declare initialPage?: PickerPage;
  #getToken?: PickerTokenSource;
  #icons?: WidgetIcons;
  #messages?: Partial<CalmLensMessages>;
  #theme?: SiteTheme | null;
  #fetch?: PickerFetch;

  get getToken(): PickerTokenSource | undefined {
    return this.#getToken;
  }
  set getToken(value: PickerTokenSource | undefined) {
    this.#getToken = value;
    this.#update();
  }

  get messages(): Partial<CalmLensMessages> | undefined {
    return this.#messages;
  }
  set messages(value: Partial<CalmLensMessages> | undefined) {
    this.#messages = value;
    this.#update();
  }
  get icons(): WidgetIcons | undefined {
    return this.#icons;
  }
  set icons(value: WidgetIcons | undefined) {
    this.#icons = value;
    this.#update();
  }

  /** The project's theme, as the comments widget takes it. */
  get theme(): SiteTheme | null | undefined {
    return this.#theme;
  }
  set theme(value: SiteTheme | null | undefined) {
    this.#theme = value;
    this.#update();
  }

  get fetch(): PickerFetch | undefined {
    return this.#fetch;
  }
  set fetch(value: PickerFetch | undefined) {
    this.#fetch = value;
    this.#update();
  }

  /** The chosen assets. */
  get selected(): readonly PickedAsset[] {
    return this.#picker?.selected ?? [];
  }

  #options(): MediaPickerOptions {
    const emit = (name: string, detail?: unknown) =>
      this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true }));
    return {
      project: this.getAttribute("project") ?? "",
      initialPage: this.initialPage,
      token: this.getAttribute("token") ?? undefined,
      tokenUrl: this.getAttribute("token-url") ?? undefined,
      getToken: this.#getToken,
      multiple: this.hasAttribute("multiple"),
      maxSelected: numberAttribute(this, "max-selected"),
      accept: this.getAttribute("accept") ?? undefined,
      folder: this.getAttribute("folder") ?? undefined,
      baseUrl: this.getAttribute("base-url") ?? undefined,
      icons: this.#icons,
      messages: this.#messages,
      theme: this.#theme,
      fetch: this.#fetch,
      onSelect: (assets) => emit("calmlens-select", assets),
      onCancel: this.hasAttribute("cancelable") ? () => emit("calmlens-cancel") : undefined,
      onSelectionChange: (assets) => emit("calmlens-selection-change", assets),
    };
  }

  connectedCallback() {
    upgradeProperties(this, ["getToken", "icons", "messages", "theme", "fetch"]);
    this.#update();
  }

  disconnectedCallback() {
    this.#picker?.destroy();
    this.#picker = undefined;
  }

  attributeChangedCallback() {
    this.#update();
  }

  #update() {
    if (!this.isConnected || !this.getAttribute("project")) return;
    if (this.#picker) this.#picker.update(this.#options());
    else {
      this.#picker = createMediaPicker(this, this.#options());
      this.initialPage = undefined;
    }
  }
}

/** Defines `<calmlens-image>`, `<calmlens-video>` and `<calmlens-media-picker>`. */
export const defineCalmLensMediaElements = (): void => {
  if (typeof customElements === "undefined") return;
  const elements = {
    "calmlens-image": CalmLensImageElement,
    "calmlens-video": CalmLensVideoElement,
    "calmlens-media-picker": CalmLensMediaPickerElement,
  };
  for (const [name, element] of Object.entries(elements)) {
    if (!customElements.get(name)) customElements.define(name, element);
  }
};

defineCalmLensMediaElements();

declare global {
  interface HTMLElementTagNameMap {
    "calmlens-image": CalmLensImageElement;
    "calmlens-video": CalmLensVideoElement;
    "calmlens-media-picker": CalmLensMediaPickerElement;
  }
  interface HTMLElementEventMap {
    "calmlens-select": CustomEvent<PickedAsset[]>;
    "calmlens-cancel": CustomEvent<undefined>;
    "calmlens-selection-change": CustomEvent<PickedAsset[]>;
  }
}
