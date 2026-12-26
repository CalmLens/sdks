// `<calmlens-image>` and `<calmlens-video>`: the responsive image and the streaming video player as
// web components. They render into the page (no shadow DOM), so the stylesheet and your own CSS
// apply.

import type { CdnTransform, ViewerClaims } from "../client/CalmLensTypes";
import { renderVideoPreview } from "../ElementPreviews";
import { type AttachableWidget, createElementWidget, type ElementOptions } from "../ui/Attach";
import {
  BaseElement,
  claimsAttribute,
  dispatchElementEvent,
  numberAttribute,
  setBooleanAttr,
  setNumberAttr,
  setStringAttr,
  upgradeProperties,
} from "../ui/ElementUtils";
import type { ImageOptions } from "../ui/Image";
import { type MountedImage, type MountImageOptions, mountImage } from "../ui/ImageWidget";
import { MediaStreamPlayer } from "../ui/MediaStream";
import type { CalmLensMessages } from "../ui/Messages";
import { getVideoView } from "../ui/Video";

const IMAGE_PROPERTIES = [
  "src",
  "alt",
  "widths",
  "sizes",
  "lens",
  "transform",
  "width",
  "height",
  "eager",
  "fetchPriority",
  "placeholder",
  "viewerClaims",
] as const;

const VIDEO_PROPERTIES = [
  "src",
  "poster",
  "lens",
  "stream",
  "captions",
  "captionsLanguage",
  "controls",
  "autoPlay",
  "muted",
  "loop",
  "width",
  "height",
  "label",
  "viewerClaims",
  "messages",
] as const;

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

  #upgrading = false;
  #image?: HTMLImageElement;
  #mounted?: MountedImage;

  get src(): string {
    return this.getAttribute("src") ?? "";
  }
  set src(value: string) {
    setStringAttr(this, "src", value);
  }

  get alt(): string {
    return this.getAttribute("alt") ?? "";
  }
  set alt(value: string) {
    setStringAttr(this, "alt", value);
  }

  get widths(): number[] | undefined {
    const raw = this.getAttribute("widths");
    if (!raw) return undefined;
    return raw
      .split(",")
      .map((width) => Number(width.trim()))
      .filter(Boolean);
  }
  set widths(value: readonly number[] | undefined) {
    setStringAttr(this, "widths", value?.length ? value.join(",") : undefined);
  }

  get sizes(): string | undefined {
    return this.getAttribute("sizes") ?? undefined;
  }
  set sizes(value: string | undefined) {
    setStringAttr(this, "sizes", value);
  }

  get lens(): string | undefined {
    return this.getAttribute("lens") ?? undefined;
  }
  set lens(value: string | undefined) {
    setStringAttr(this, "lens", value);
  }

  get transform(): CdnTransform | undefined {
    const raw = this.getAttribute("transform");
    if (!raw) return undefined;
    if (raw.startsWith("{")) {
      try {
        return JSON.parse(raw) as CdnTransform;
      } catch {
        return raw;
      }
    }
    return raw;
  }
  set transform(value: CdnTransform | undefined) {
    setStringAttr(
      this,
      "transform",
      value === undefined ? undefined : typeof value === "string" ? value : JSON.stringify(value),
    );
  }

  get width(): number | undefined {
    return numberAttribute(this, "width");
  }
  set width(value: number | undefined) {
    setNumberAttr(this, "width", value);
  }

  get height(): number | undefined {
    return numberAttribute(this, "height");
  }
  set height(value: number | undefined) {
    setNumberAttr(this, "height", value);
  }

  get eager(): boolean {
    return this.hasAttribute("eager");
  }
  set eager(value: boolean) {
    setBooleanAttr(this, "eager", value);
  }

  get fetchPriority(): ImageOptions["fetchPriority"] {
    return (this.getAttribute("fetch-priority") as ImageOptions["fetchPriority"]) ?? undefined;
  }
  set fetchPriority(value: ImageOptions["fetchPriority"]) {
    setStringAttr(this, "fetch-priority", value);
  }

  get placeholder(): string | undefined {
    return this.getAttribute("placeholder") ?? undefined;
  }
  set placeholder(value: string | undefined) {
    setStringAttr(this, "placeholder", value);
  }

  get viewerClaims(): ViewerClaims | undefined {
    return claimsAttribute(this);
  }
  set viewerClaims(value: ViewerClaims | undefined) {
    setStringAttr(this, "viewer-claims", value ? JSON.stringify(value) : undefined);
  }

  connectedCallback() {
    this.#upgrading = true;
    try {
      upgradeProperties(this, IMAGE_PROPERTIES);
    } finally {
      this.#upgrading = false;
    }
    this.style.display ||= "inline-block";
    this.#render();
  }

  disconnectedCallback() {
    this.#detach();
  }

  attributeChangedCallback() {
    if (!this.#upgrading) this.#render();
  }

  #detach() {
    this.#mounted?.destroy();
    this.#mounted = undefined;
  }

  #render() {
    if (!this.isConnected) return;
    const src = this.getAttribute("src");
    if (!src) {
      this.#detach();
      this.replaceChildren();
      this.#image = undefined;
      return;
    }
    const options: MountImageOptions = {
      src,
      alt: this.alt,
      widths: this.widths,
      sizes: this.sizes,
      lens: this.lens,
      transform: this.transform,
      width: this.width,
      height: this.height,
      eager: this.eager,
      fetchPriority: this.fetchPriority,
      placeholder: this.placeholder,
      viewerClaims: this.viewerClaims,
      onLoad: () => dispatchElementEvent(this, "calmlens-load"),
      onError: () => dispatchElementEvent(this, "calmlens-error"),
    };
    if (this.#mounted) {
      this.#mounted.update(options);
      return;
    }
    this.#image ??= document.createElement("img");
    this.#image.setAttribute("data-cl-widget", "image");
    this.#mounted = mountImage(this.#image, options);
    if (this.#image.parentNode !== this) this.replaceChildren(this.#image);
  }
}

/**
 * `<calmlens-video src="…">` plays a video asset: its adaptive (HLS) stream where there is one,
 * otherwise its rendered file, with its preview still as the poster and its captions as a
 * `<track>`. Attributes: `src`, `poster` (a URL, or `none`), `lens`, `no-stream`, `no-captions`,
 * `captions-language`, `no-controls`, `autoplay`, `muted`, `loop`, `width`, `height`, `label`
 * and `viewer-claims` (JSON). Properties: `messages`. The inner `<video>` is `element.video`.
 * Dispatches `calmlens-load`, `calmlens-error`, `calmlens-play`, `calmlens-ended`, and
 * `calmlens-timeupdate`.
 */
export class CalmLensVideoElement extends BaseElement {
  static observedAttributes = [
    "src",
    "poster",
    "lens",
    "no-stream",
    "no-captions",
    "captions-language",
    "no-controls",
    "autoplay",
    "muted",
    "loop",
    "width",
    "height",
    "label",
    "viewer-claims",
  ];

  #upgrading = false;
  #video?: HTMLVideoElement;
  #track?: HTMLTrackElement;
  #messages?: Partial<CalmLensMessages>;
  #streams = new MediaStreamPlayer(() => false);

  get src(): string {
    return this.getAttribute("src") ?? "";
  }
  set src(value: string) {
    setStringAttr(this, "src", value);
  }

  get poster(): string | false | undefined {
    const value = this.getAttribute("poster");
    if (value === null) return undefined;
    return value === "none" ? false : value;
  }
  set poster(value: string | false | undefined) {
    setStringAttr(this, "poster", value === false ? "none" : value);
  }

  get lens(): string | undefined {
    return this.getAttribute("lens") ?? undefined;
  }
  set lens(value: string | undefined) {
    setStringAttr(this, "lens", value);
  }

  get stream(): boolean {
    return !this.hasAttribute("no-stream");
  }
  set stream(value: boolean) {
    setBooleanAttr(this, "no-stream", !value);
  }

  get captions(): boolean {
    return !this.hasAttribute("no-captions");
  }
  set captions(value: boolean) {
    setBooleanAttr(this, "no-captions", !value);
  }

  get captionsLanguage(): string | undefined {
    return this.getAttribute("captions-language") ?? undefined;
  }
  set captionsLanguage(value: string | undefined) {
    setStringAttr(this, "captions-language", value);
  }

  get controls(): boolean {
    return !this.hasAttribute("no-controls");
  }
  set controls(value: boolean) {
    setBooleanAttr(this, "no-controls", !value);
  }

  get autoPlay(): boolean {
    return this.hasAttribute("autoplay");
  }
  set autoPlay(value: boolean) {
    setBooleanAttr(this, "autoplay", value);
  }

  get muted(): boolean {
    return this.hasAttribute("muted");
  }
  set muted(value: boolean) {
    setBooleanAttr(this, "muted", value);
  }

  get loop(): boolean {
    return this.hasAttribute("loop");
  }
  set loop(value: boolean) {
    setBooleanAttr(this, "loop", value);
  }

  get width(): number | undefined {
    return numberAttribute(this, "width");
  }
  set width(value: number | undefined) {
    setNumberAttr(this, "width", value);
  }

  get height(): number | undefined {
    return numberAttribute(this, "height");
  }
  set height(value: number | undefined) {
    setNumberAttr(this, "height", value);
  }

  get label(): string | undefined {
    return this.getAttribute("label") ?? undefined;
  }
  set label(value: string | undefined) {
    setStringAttr(this, "label", value);
  }

  get viewerClaims(): ViewerClaims | undefined {
    return claimsAttribute(this);
  }
  set viewerClaims(value: ViewerClaims | undefined) {
    setStringAttr(this, "viewer-claims", value ? JSON.stringify(value) : undefined);
  }

  /** Replaces the element's text, such as the captions track's label (`captions`). */
  get messages(): Partial<CalmLensMessages> | undefined {
    return this.#messages;
  }
  set messages(value: Partial<CalmLensMessages> | undefined) {
    this.#messages = value;
    if (!this.#upgrading) this.#render();
  }

  /** The `<video>` the element plays in, for its media API. */
  get video(): HTMLVideoElement | undefined {
    return this.#video;
  }

  play(): Promise<void> | undefined {
    return this.#video?.play();
  }

  pause(): void {
    this.#video?.pause();
  }

  connectedCallback() {
    this.#upgrading = true;
    try {
      upgradeProperties(this, VIDEO_PROPERTIES);
    } finally {
      this.#upgrading = false;
    }
    this.style.display ||= "inline-block";
    this.#render();
  }

  disconnectedCallback() {
    this.#streams.stop();
  }

  attributeChangedCallback() {
    if (!this.#upgrading) this.#render();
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
    const view = getVideoView({
      src,
      poster: this.poster,
      lens: this.lens,
      stream: this.stream,
      captions: this.captions,
      captionsLanguage: this.captionsLanguage,
      messages: this.#messages,
      viewerClaims: this.viewerClaims,
    });
    let video = this.#video;
    if (!video) {
      video = document.createElement("video");
      video.setAttribute("data-cl-widget", "video");
      video.playsInline = true;
      video.preload = "metadata";
      video.addEventListener("loadedmetadata", () => dispatchElementEvent(this, "calmlens-load"));
      video.addEventListener("play", () => dispatchElementEvent(this, "calmlens-play"));
      video.addEventListener("ended", () => dispatchElementEvent(this, "calmlens-ended"));
      video.addEventListener("timeupdate", () =>
        dispatchElementEvent(this, "calmlens-timeupdate", video!.currentTime),
      );
      video.addEventListener("error", () => {
        if (!this.#streams.recover(video!)) dispatchElementEvent(this, "calmlens-error");
      });
      this.#video = video;
      this.replaceChildren(video);
    }
    video.controls = this.controls;
    video.autoplay = this.autoPlay;
    // `muted` is a property; the attribute only sets its default.
    video.muted = this.muted;
    video.defaultMuted = video.muted;
    video.loop = this.loop;
    setNumberAttr(video, "width", this.width);
    setNumberAttr(video, "height", this.height);
    setStringAttr(video, "aria-label", this.label);
    setStringAttr(video, "poster", view.poster);
    // The captions come from the CDN, another origin: a track loads only through CORS.
    setStringAttr(video, "crossorigin", view.captions ? "anonymous" : undefined);
    if (view.captions) {
      if (!this.#track) {
        this.#track = document.createElement("track");
        this.#track.kind = "captions";
        this.#track.default = true;
        video.append(this.#track);
      }
      setStringAttr(this.#track, "src", view.captions.src);
      setStringAttr(this.#track, "srclang", view.captions.language);
      setStringAttr(this.#track, "label", view.captions.label);
    } else {
      this.#track?.remove();
      this.#track = undefined;
    }
    // A stream sets the element's source itself; without one the file plays.
    if (!view.stream && video.getAttribute("src") !== view.src) video.src = view.src;
    this.#streams.update(video, view);
  }
}

/** A video player, for `attach`. */
export const videoWidget: AttachableWidget<
  ElementOptions<CalmLensVideoElement, (typeof VIDEO_PROPERTIES)[number], "src">,
  CalmLensVideoElement
> = /* @__PURE__ */ createElementWidget({
  name: "video",
  element: CalmLensVideoElement,
  optionNames: VIDEO_PROPERTIES,
  preview: renderVideoPreview,
  root: () => ({ style: "display: inline-block" }),
});
