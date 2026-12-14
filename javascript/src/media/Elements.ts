// `<calmlens-image>`, `<calmlens-video>` and `<calmlens-media-picker>`: the responsive image, the
// streaming video player and the media picker as web components. They render into the page (no
// shadow DOM), so the stylesheet and your own CSS apply.

import type { CdnTransform, ViewerClaims } from "../client/CalmLensTypes";
import {
  BaseElement,
  type CustomElementAttributes,
  claimsAttribute,
  dispatchElementEvent,
  numberAttribute,
  setBooleanAttr,
  setNumberAttr,
  setStringAttr,
  syncMultipleFormValue,
  upgradeProperties,
} from "../ui/ElementUtils";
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

const PICKER_PROPERTIES = [
  "projectId",
  "token",
  "tokenUrl",
  "multiple",
  "maxSelected",
  "accept",
  "folderId",
  "baseUrl",
  "cancelable",
  "name",
  "disabled",
  "getToken",
  "icons",
  "messages",
  "theme",
  "fetch",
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

  attributeChangedCallback() {
    if (!this.#upgrading) this.#render();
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
    });
    let image = this.#image;
    if (!image) {
      image = document.createElement("img");
      image.setAttribute("data-cl-widget", "image");
      image.addEventListener("load", () => {
        image!.dataset.clLoaded = "";
        dispatchElementEvent(this, "calmlens-load");
      });
      image.addEventListener("error", () => dispatchElementEvent(this, "calmlens-error"));
      this.#image = image;
      this.replaceChildren(image);
    }
    // `loading` and `sizes` go before `srcset` and `src`, so a lazy image isn't fetched eagerly.
    setStringAttr(image, "loading", view.loading);
    setStringAttr(image, "decoding", view.decoding);
    setStringAttr(image, "fetchpriority", view.fetchPriority);
    setNumberAttr(image, "width", view.width);
    setNumberAttr(image, "height", view.height);
    setStringAttr(image, "alt", this.alt);
    setStringAttr(image, "sizes", view.sizes);
    if (image.getAttribute("src") !== view.src) delete image.dataset.clLoaded;
    setStringAttr(image, "srcset", view.srcSet);
    setStringAttr(image, "src", view.src);
    if (view.placeholderUrl) {
      image.style.setProperty(IMAGE_PLACEHOLDER_PROPERTY, placeholderCssValue(view.placeholderUrl));
    } else image.style.removeProperty(IMAGE_PLACEHOLDER_PROPERTY);
    if (image.complete && image.naturalWidth > 0) image.dataset.clLoaded = "";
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

/**
 * `<calmlens-media-picker project-id="proj_…" token-url="/api/client-token">` lists a project's folders
 * and assets for your users to choose from, and dispatches `calmlens-select` with the chosen
 * assets (`{ id, url, … }[]`). Attributes: `project-id`, `token`, `token-url`, `multiple`,
 * `max-selected`, `accept`, `folder-id`, `base-url`, and `name` (form-associated). Properties:
 * `getToken`, `messages`, `theme`, `fetch` and `selected`. Also dispatches `calmlens-cancel`
 * (from the cancel button, shown when `cancelable` is set) and `calmlens-selection-change`.
 */
export class CalmLensMediaPickerElement extends BaseElement {
  static formAssociated = true;

  static observedAttributes = [
    "project-id",
    "token",
    "token-url",
    "multiple",
    "max-selected",
    "accept",
    "folder-id",
    "base-url",
    "cancelable",
    "name",
    "disabled",
  ];

  #internals = typeof this.attachInternals === "function" ? this.attachInternals() : undefined;
  #formDisabled = false;
  #upgrading = false;
  #picker?: MediaPicker;
  /** Set before connection. The first mount consumes this page. */
  declare initialPage?: PickerPage;
  #getToken?: PickerTokenSource;
  #icons?: WidgetIcons;
  #messages?: Partial<CalmLensMessages>;
  #theme?: SiteTheme | null;
  #fetch?: PickerFetch;

  get form(): HTMLFormElement | null {
    return this.#internals?.form ?? null;
  }

  get name(): string {
    return this.getAttribute("name") ?? "";
  }
  set name(value: string) {
    setStringAttr(this, "name", value || undefined);
  }

  get disabled(): boolean {
    return this.hasAttribute("disabled") || this.#formDisabled;
  }
  set disabled(value: boolean) {
    setBooleanAttr(this, "disabled", value);
  }

  get projectId(): string {
    return this.getAttribute("project-id") ?? "";
  }
  set projectId(value: string) {
    setStringAttr(this, "project-id", value);
  }

  get token(): string | undefined {
    return this.getAttribute("token") ?? undefined;
  }
  set token(value: string | undefined) {
    setStringAttr(this, "token", value);
  }

  get tokenUrl(): string | undefined {
    return this.getAttribute("token-url") ?? undefined;
  }
  set tokenUrl(value: string | undefined) {
    setStringAttr(this, "token-url", value);
  }

  get multiple(): boolean {
    return this.hasAttribute("multiple");
  }
  set multiple(value: boolean) {
    setBooleanAttr(this, "multiple", value);
  }

  get maxSelected(): number | undefined {
    return numberAttribute(this, "max-selected");
  }
  set maxSelected(value: number | undefined) {
    setNumberAttr(this, "max-selected", value);
  }

  get accept(): string | undefined {
    return this.getAttribute("accept") ?? undefined;
  }
  set accept(value: string | undefined) {
    setStringAttr(this, "accept", value);
  }

  get folderId(): string | undefined {
    return this.getAttribute("folder-id") ?? undefined;
  }
  set folderId(value: string | undefined) {
    setStringAttr(this, "folder-id", value);
  }

  get baseUrl(): string | undefined {
    return this.getAttribute("base-url") ?? undefined;
  }
  set baseUrl(value: string | undefined) {
    setStringAttr(this, "base-url", value);
  }

  get cancelable(): boolean {
    return this.hasAttribute("cancelable");
  }
  set cancelable(value: boolean) {
    setBooleanAttr(this, "cancelable", value);
  }

  get getToken(): PickerTokenSource | undefined {
    return this.#getToken;
  }
  set getToken(value: PickerTokenSource | undefined) {
    this.#getToken = value;
    if (!this.#upgrading) this.#update();
  }

  get messages(): Partial<CalmLensMessages> | undefined {
    return this.#messages;
  }
  set messages(value: Partial<CalmLensMessages> | undefined) {
    this.#messages = value;
    if (!this.#upgrading) this.#update();
  }
  get icons(): WidgetIcons | undefined {
    return this.#icons;
  }
  set icons(value: WidgetIcons | undefined) {
    this.#icons = value;
    if (!this.#upgrading) this.#update();
  }

  /** The project's theme, as the comments widget takes it. */
  get theme(): SiteTheme | null | undefined {
    return this.#theme;
  }
  set theme(value: SiteTheme | null | undefined) {
    this.#theme = value;
    if (!this.#upgrading) this.#update();
  }

  get fetch(): PickerFetch | undefined {
    return this.#fetch;
  }
  set fetch(value: PickerFetch | undefined) {
    this.#fetch = value;
    if (!this.#upgrading) this.#update();
  }

  /** The chosen assets. */
  get selected(): readonly PickedAsset[] {
    return this.#picker?.selected ?? [];
  }

  clearSelection(): void {
    this.#picker?.clearSelection();
    this.#syncFormValue([]);
  }

  formDisabledCallback(disabled: boolean): void {
    this.#formDisabled = disabled;
    this.toggleAttribute("data-cl-disabled", this.disabled);
  }

  formResetCallback(): void {
    this.clearSelection();
  }

  #syncFormValue(assets: readonly PickedAsset[]) {
    syncMultipleFormValue(
      this.#internals,
      this.name || "calmlens",
      assets.map((asset) => asset.id),
    );
  }

  #options(): MediaPickerOptions {
    return {
      projectId: this.projectId,
      initialPage: this.initialPage,
      token: this.token,
      tokenUrl: this.tokenUrl,
      getToken: this.#getToken,
      multiple: this.multiple,
      maxSelected: this.maxSelected,
      accept: this.accept,
      folderId: this.folderId,
      baseUrl: this.baseUrl,
      icons: this.#icons,
      messages: this.#messages,
      theme: this.#theme,
      fetch: this.#fetch,
      onSelect: (assets) => dispatchElementEvent(this, "calmlens-select", assets),
      onCancel: this.cancelable ? () => dispatchElementEvent(this, "calmlens-cancel") : undefined,
      onSelectionChange: (assets) => {
        this.#syncFormValue(assets);
        dispatchElementEvent(this, "calmlens-selection-change", assets);
      },
    };
  }

  connectedCallback() {
    this.#upgrading = true;
    try {
      upgradeProperties(this, PICKER_PROPERTIES);
    } finally {
      this.#upgrading = false;
    }
    this.#update();
  }

  disconnectedCallback() {
    this.#picker?.destroy();
    this.#picker = undefined;
  }

  attributeChangedCallback() {
    if (!this.#upgrading) this.#update();
  }

  #update() {
    if (!this.isConnected || !this.projectId) return;
    if (this.#picker) this.#picker.update(this.#options());
    else {
      this.#picker = createMediaPicker(this, this.#options());
      this.initialPage = undefined;
    }
    this.#syncFormValue(this.selected);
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
  namespace JSX {
    interface IntrinsicElements {
      "calmlens-image": CustomElementAttributes<{
        src: string;
        alt: string;
        widths?: string | number[];
        sizes?: string;
        lens?: string;
        transform?: string | CdnTransform;
        width?: number | string;
        height?: number | string;
        eager?: boolean | string;
        "fetch-priority"?: ImageOptions["fetchPriority"];
        fetchPriority?: ImageOptions["fetchPriority"];
        placeholder?: string;
        "viewer-claims"?: string;
        viewerClaims?: ViewerClaims;
      }>;
      "calmlens-video": CustomElementAttributes<{
        src: string;
        poster?: string;
        lens?: string;
        "no-stream"?: boolean | string;
        stream?: boolean;
        "no-captions"?: boolean | string;
        captions?: boolean;
        "captions-language"?: string;
        captionsLanguage?: string;
        "no-controls"?: boolean | string;
        controls?: boolean;
        autoplay?: boolean | string;
        autoPlay?: boolean;
        muted?: boolean | string;
        loop?: boolean | string;
        width?: number | string;
        height?: number | string;
        label?: string;
        "viewer-claims"?: string;
        viewerClaims?: ViewerClaims;
      }>;
      "calmlens-media-picker": CustomElementAttributes<{
        name?: string;
        disabled?: boolean | string;
        "project-id"?: string;
        projectId?: string;
        token?: string;
        "token-url"?: string;
        tokenUrl?: string;
        multiple?: boolean | string;
        "max-selected"?: number | string;
        maxSelected?: number;
        accept?: string;
        "folder-id"?: string;
        folderId?: string;
        "base-url"?: string;
        baseUrl?: string;
        cancelable?: boolean | string;
      }>;
    }
  }
}
