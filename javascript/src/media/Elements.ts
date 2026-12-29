// `<calmlens-image>`, `<calmlens-video>` and `<calmlens-audio>`: the responsive image and the
// streaming players as web components. They render into the page (no shadow DOM), so the stylesheet and your own CSS
// apply.

import type { CdnTransform, ViewerClaims } from "../client/CalmLensTypes";
import { renderAudioPreview, renderVideoPreview } from "../ElementPreviews";
import { type AttachableWidget, createElementWidget, type ElementOptions } from "../ui/Attach";
import { type AudioView, getAudioView } from "../ui/Audio";
import type { WidgetClassNames } from "../ui/ClassNames";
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
import type { WidgetIcons } from "../ui/Icons";
import type { ImageOptions } from "../ui/Image";
import { type MountedImage, type MountImageOptions, mountImage } from "../ui/ImageWidget";
import type { LocaleInput } from "../ui/Locale";
import { MediaStreamPlayer } from "../ui/MediaStream";
import type { CalmLensMessages } from "../ui/Messages";
import { listenToPlayer } from "../ui/Player";
import { getVideoView, type VideoView } from "../ui/Video";
import { handleVideoShortcut, mountVideoChrome, type VideoChrome } from "../ui/VideoControls";
import { createWaveform, type WaveformWidget } from "../ui/waveform/Widget";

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
  "thumbnails",
  "keyboardShortcuts",
  "stream",
  "captions",
  "captionsLanguage",
  "controls",
  "controlsMode",
  "autoPlay",
  "muted",
  "loop",
  "width",
  "height",
  "label",
  "viewerClaims",
  "icons",
  "classNames",
  "locale",
  "messages",
] as const;

const AUDIO_PROPERTIES = [
  "src",
  "waveform",
  "peaks",
  "stream",
  "captions",
  "captionsLanguage",
  "controls",
  "autoPlay",
  "muted",
  "loop",
  "label",
  "viewerClaims",
  "locale",
  "messages",
  "icons",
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

const PLAYER_ATTRIBUTES = [
  "src",
  "no-stream",
  "no-captions",
  "captions-language",
  "no-controls",
  "autoplay",
  "muted",
  "loop",
  "label",
  "viewer-claims",
];

/** What `<calmlens-video>` and `<calmlens-audio>` share: the player, its attributes and events. */
abstract class PlayerElement<E extends HTMLMediaElement> extends BaseElement {
  #upgrading = false;
  #media?: E;
  #track?: HTMLTrackElement;
  #messages?: Partial<CalmLensMessages>;
  #streams = new MediaStreamPlayer(() => false);

  /** @internal Whether it has controls of its own, in place of the browser's. */
  protected get hasOwnControls(): boolean {
    return false;
  }
  /** @internal */
  protected abstract readonly properties: readonly string[];
  /** @internal */
  protected abstract getView(src: string): VideoView | AudioView;
  /** @internal Puts a new player in the element. */
  protected abstract place(media: E): void;
  /** @internal Shows what the view has beyond the player, after each change. */
  protected abstract sync(media: E, view: VideoView | AudioView): void;

  get src(): string {
    return this.getAttribute("src") ?? "";
  }
  set src(value: string) {
    setStringAttr(this, "src", value);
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
    this.render();
  }

  /** @internal */
  protected get media(): E | undefined {
    return this.#media;
  }

  play(): Promise<void> | undefined {
    return this.#media?.play();
  }

  pause(): void {
    this.#media?.pause();
  }

  connectedCallback() {
    this.#upgrading = true;
    try {
      upgradeProperties(this, this.properties);
    } finally {
      this.#upgrading = false;
    }
    this.render();
  }

  disconnectedCallback() {
    this.#streams.stop();
  }

  attributeChangedCallback() {
    this.render();
  }

  /** @internal */
  protected render() {
    if (this.#upgrading || !this.isConnected) return;
    const src = this.getAttribute("src");
    if (!src) {
      this.#streams.stop();
      this.replaceChildren();
      this.#media = undefined;
      this.#track = undefined;
      return;
    }
    const view = this.getView(src);
    let media = this.#media;
    if (!media) {
      const created = document.createElement(view.kind) as HTMLMediaElement as E;
      if (view.kind === "video") created.setAttribute("playsinline", "");
      created.preload = "metadata";
      listenToPlayer(created, this.#streams, {
        onLoad: () => dispatchElementEvent(this, "calmlens-load"),
        onError: () => dispatchElementEvent(this, "calmlens-error"),
        onPlay: () => dispatchElementEvent(this, "calmlens-play"),
        onEnded: () => dispatchElementEvent(this, "calmlens-ended"),
        onTimeUpdate: () => dispatchElementEvent(this, "calmlens-timeupdate", created.currentTime),
      });
      media = created;
      this.#media = created;
      this.place(created);
    }
    media.controls = this.controls && !this.hasOwnControls;
    media.autoplay = this.autoPlay;
    // `muted` is a property; the attribute only sets its default.
    media.muted = this.muted;
    media.defaultMuted = media.muted;
    media.loop = this.loop;
    setStringAttr(media, "aria-label", this.label);
    // The captions come from the CDN, another origin: a track loads only through CORS.
    setStringAttr(media, "crossorigin", view.captions ? "anonymous" : undefined);
    if (view.captions) {
      if (!this.#track) {
        this.#track = document.createElement("track");
        this.#track.kind = "captions";
        this.#track.default = true;
        media.append(this.#track);
      }
      setStringAttr(this.#track, "src", view.captions.src);
      setStringAttr(this.#track, "srclang", view.captions.language);
      setStringAttr(this.#track, "label", view.captions.label);
    } else {
      this.#track?.remove();
      this.#track = undefined;
    }
    this.sync(media, view);
    // A stream sets the element's source itself; without one the file plays.
    if (!view.stream && media.getAttribute("src") !== view.src) media.src = view.src;
    this.#streams.update(media, view);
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
export class CalmLensVideoElement extends PlayerElement<HTMLVideoElement> {
  static observedAttributes = [
    ...PLAYER_ATTRIBUTES,
    "poster",
    "lens",
    "width",
    "height",
    "controls",
    "thumbnails",
    "no-keyboard-shortcuts",
    "locale",
  ];

  #chrome?: VideoChrome;
  #icons?: WidgetIcons;
  #classNames?: WidgetClassNames;
  #locale?: LocaleInput;
  #shortcutListener?: (event: KeyboardEvent) => void;

  /** @internal */
  protected readonly properties = VIDEO_PROPERTIES;

  /** @internal */
  protected override get hasOwnControls(): boolean {
    return this.controlsMode === "custom";
  }

  get controlsMode(): "native" | "custom" {
    return this.getAttribute("controls") === "custom" ? "custom" : "native";
  }
  set controlsMode(value: "native" | "custom") {
    setStringAttr(this, "controls", value === "custom" ? "custom" : undefined);
  }

  get thumbnails(): string | undefined {
    return this.getAttribute("thumbnails") ?? undefined;
  }
  set thumbnails(value: string | undefined) {
    setStringAttr(this, "thumbnails", value);
  }

  get keyboardShortcuts(): boolean {
    return !this.hasAttribute("no-keyboard-shortcuts");
  }
  set keyboardShortcuts(value: boolean) {
    setBooleanAttr(this, "no-keyboard-shortcuts", !value);
  }

  get icons(): WidgetIcons | undefined {
    return this.#icons;
  }
  set icons(value: WidgetIcons | undefined) {
    this.#icons = value;
    this.render();
  }

  get classNames(): WidgetClassNames | undefined {
    return this.#classNames;
  }
  set classNames(value: WidgetClassNames | undefined) {
    this.#classNames = value;
    this.render();
  }

  get locale(): LocaleInput | undefined {
    return this.#locale ?? (this.getAttribute("locale") || undefined);
  }
  set locale(value: LocaleInput | undefined) {
    this.#locale = value;
    if (typeof value === "string") setStringAttr(this, "locale", value);
    else if (value === undefined) this.removeAttribute("locale");
    this.render();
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

  /** The `<video>` the element plays in, for its media API. */
  get video(): HTMLVideoElement | undefined {
    return this.media;
  }

  connectedCallback() {
    this.style.display ||= "inline-block";
    super.connectedCallback();
  }

  disconnectedCallback() {
    this.#chrome?.destroy();
    this.#chrome = undefined;
    if (this.#shortcutListener) {
      this.removeEventListener("keydown", this.#shortcutListener);
      this.#shortcutListener = undefined;
    }
    super.disconnectedCallback();
  }

  /** @internal */
  protected getView(src: string) {
    return getVideoView({
      src,
      poster: this.poster,
      lens: this.lens,
      stream: this.stream,
      captions: this.captions,
      captionsLanguage: this.captionsLanguage,
      messages: this.messages,
      locale: this.locale,
      viewerClaims: this.viewerClaims,
    });
  }

  /** @internal */
  protected place(video: HTMLVideoElement) {
    video.setAttribute("data-cl-widget", "video");
    this.replaceChildren(video);
  }

  /** @internal */
  protected sync(video: HTMLVideoElement, view: VideoView) {
    setNumberAttr(video, "width", this.width);
    setNumberAttr(video, "height", this.height);
    setStringAttr(video, "poster", view.poster);
    const wantCustom = this.controls && this.controlsMode === "custom";
    if (wantCustom) {
      if (this.#shortcutListener) {
        this.removeEventListener("keydown", this.#shortcutListener);
        this.#shortcutListener = undefined;
      }
      const chromeOptions = {
        thumbnailsUrl: this.thumbnails,
        icons: this.#icons,
        messages: this.messages,
        keyboardShortcuts: this.keyboardShortcuts,
        classNames: this.#classNames,
        locale: this.locale,
      };
      if (this.#chrome) {
        this.#chrome.update(chromeOptions);
      } else {
        this.#chrome = mountVideoChrome(video, { container: this, ...chromeOptions });
      }
    } else {
      if (this.#chrome) {
        this.#chrome.destroy();
        this.#chrome = undefined;
        this.removeAttribute("data-cl-part");
      }
      if (!this.#shortcutListener) {
        this.#shortcutListener = (event) => {
          if (!this.keyboardShortcuts) return;
          handleVideoShortcut(event, video, this);
        };
        this.addEventListener("keydown", this.#shortcutListener);
      }
    }
  }
}

/**
 * `<calmlens-audio src="…">` plays an audio asset: its adaptive (HLS) stream where there is one,
 * otherwise its rendered file. Its waveform is its controls; `no-waveform` shows the browser's own,
 * and `no-controls` the waveform without the play button and times. Attributes: `src`, `no-waveform`, `no-stream`,
 * `no-captions`, `captions-language`, `no-controls`, `autoplay`, `muted`, `loop`, `label` and
 * `viewer-claims` (JSON). Properties: `messages`, `icons` and `peaks` (from the asset's info, which it
 * reads itself without them). The inner `<audio>` is `element.audio`. Dispatches
 * `calmlens-load`, `calmlens-error`, `calmlens-play`, `calmlens-ended`, and
 * `calmlens-timeupdate`.
 */
export class CalmLensAudioElement extends PlayerElement<HTMLAudioElement> {
  static observedAttributes = [...PLAYER_ATTRIBUTES, "no-waveform", "locale"];

  #peaks?: readonly number[];
  #locale?: LocaleInput;
  #icons?: WidgetIcons;
  #box?: HTMLElement;
  #waveform?: { root: HTMLElement; widget: WaveformWidget };

  /** @internal */
  protected readonly properties = AUDIO_PROPERTIES;

  get waveform(): boolean {
    return !this.hasAttribute("no-waveform");
  }
  set waveform(value: boolean) {
    setBooleanAttr(this, "no-waveform", !value);
  }

  /** The waveform's peaks, from 0 to 1: `content.rendered.peaks` of `getAssetInfo`. */
  get peaks(): readonly number[] | undefined {
    return this.#peaks;
  }
  set peaks(value: readonly number[] | undefined) {
    this.#peaks = value;
    this.render();
  }

  /** Your own icons for the waveform's button. */
  get icons(): WidgetIcons | undefined {
    return this.#icons;
  }
  set icons(value: WidgetIcons | undefined) {
    this.#icons = value;
    this.render();
  }

  get locale(): LocaleInput | undefined {
    return this.#locale ?? (this.getAttribute("locale") || undefined);
  }
  set locale(value: LocaleInput | undefined) {
    this.#locale = value;
    if (typeof value === "string") setStringAttr(this, "locale", value);
    else if (value === undefined) this.removeAttribute("locale");
    this.render();
  }

  /** The `<audio>` the element plays in, for its media API. */
  get audio(): HTMLAudioElement | undefined {
    return this.media;
  }

  connectedCallback() {
    this.style.display ||= "block";
    super.connectedCallback();
  }

  /** @internal */
  protected getView(src: string) {
    return getAudioView({
      src,
      waveform: this.waveform,
      peaks: this.#peaks,
      stream: this.stream,
      captions: this.captions,
      captionsLanguage: this.captionsLanguage,
      messages: this.messages,
      locale: this.locale,
      viewerClaims: this.viewerClaims,
    });
  }

  /** @internal */
  protected place(audio: HTMLAudioElement) {
    this.#box = document.createElement("div");
    this.#box.setAttribute("data-cl-widget", "audio");
    this.#box.append(audio);
    this.#waveform?.widget.destroy();
    this.#waveform = undefined;
    this.replaceChildren(this.#box);
  }

  /** @internal */
  protected get hasOwnControls() {
    return this.waveform;
  }

  /** @internal */
  protected sync(audio: HTMLAudioElement) {
    if (!this.waveform) {
      this.#waveform?.widget.destroy();
      this.#waveform?.root.remove();
      this.#waveform = undefined;
      return;
    }
    const options = {
      media: audio,
      src: this.src,
      peaks: this.#peaks,
      viewerClaims: this.viewerClaims,
      messages: this.messages,
      locale: this.locale,
      icons: this.#icons,
      label: this.label,
      trackOnly: !this.controls,
    };
    if (this.#waveform) {
      this.#waveform.widget.update(options);
      return;
    }
    const root = document.createElement("div");
    this.#box?.prepend(root);
    this.#waveform = { root, widget: createWaveform(root, options) };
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

/** Plays an audio asset, for `attach`. */
export const audioWidget: AttachableWidget<
  ElementOptions<CalmLensAudioElement, (typeof AUDIO_PROPERTIES)[number], "src">,
  CalmLensAudioElement
> = /* @__PURE__ */ createElementWidget({
  name: "audio",
  element: CalmLensAudioElement,
  optionNames: AUDIO_PROPERTIES,
  preview: renderAudioPreview,
  root: () => ({ style: "display: block" }),
});
