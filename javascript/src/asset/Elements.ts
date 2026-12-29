// `<calmlens-asset>`: any asset, shown the way that suits it, as a web component.

import type { CdnTransform, ViewerClaims } from "../client/CalmLensTypes";
import { renderAssetPreview } from "../ElementPreviews";
import {
  type AssetDisplay,
  type AssetOptions,
  AssetSession,
  assetAlt,
  getAssetAspectRatio,
  getAssetImageView,
  getAssetView,
  getAssetViewKey,
  getShownAvailability,
  INSTANT_LOAD_MS,
  isImageReady,
} from "../ui/Asset";
import { drawAssetContent, drawPlaceholder } from "../ui/AssetContent";
import {
  AssetViewerMount,
  getMountedViewerOptions,
  isMountedViewerKind,
} from "../ui/AssetViewerMount";
import { type AttachableWidget, createElementWidget, type ElementOptions } from "../ui/Attach";
import { clearClassNames, syncClassNames, type WidgetClassNames } from "../ui/ClassNames";
import { type Child, pageDraw } from "../ui/Dom";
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
import { renderWidgetCrashFallback } from "../ui/ErrorFallback";
import { createFileIconSvg } from "../ui/FileIcons";
import type { WidgetIcons } from "../ui/Icons";
import type { ImageView } from "../ui/Image";
import { type WidgetLoading, whenNearViewport } from "../ui/LazyMount";
import {
  clearLocaleAttributes,
  type LocaleInput,
  resolveLocaleMessages,
  syncLocaleAttributes,
} from "../ui/Locale";
import { MediaStreamPlayer } from "../ui/MediaStream";
import { type CalmLensMessages, resolveMessages } from "../ui/Messages";
import { hasFailed, PendingImage } from "../ui/PendingImage";
import { listenToPlayer } from "../ui/Player";
import { ASSET_FILE_ICON_SIZE } from "../ui/Props";
import type { PdfAssetOptions, ViewerAsset } from "../ui/viewers";
import { createWaveform, type WaveformOptions, type WaveformWidget } from "../ui/waveform/Widget";

export const ASSET_PROPERTIES = [
  "src",
  "display",
  "viewerClaims",
  "alt",
  "fit",
  "aspectRatio",
  "lazy",
  "fetchPriority",
  "lens",
  "transform",
  "widths",
  "sizes",
  "controls",
  "autoPlay",
  "muted",
  "loop",
  "stream",
  "initialPage",
  "pageSize",
  "icons",
  "classNames",
  "locale",
  "loading",
  "messages",
  "info",
  "onExpired",
  "pdf",
  "getText",
  "renderUnavailable",
  "renderAgeGate",
] as const;

/**
 * `<calmlens-asset src="…" alt="…">` shows any asset from its asset URL (public, or signed by your
 * server), natively in the page, the same way `CalmLensAsset` does in React, Vue and Svelte. It
 * reads `{src}/info` once connected, unless the `info` property is set. Attributes: `src`,
 * `display` (`full` or `preview`), `viewer-claims` (JSON), `alt`, `fit`, `aspect-ratio`, `eager`,
 * `fetch-priority`, `lens`, `transform`, `widths` (comma-separated), `sizes`, `no-controls`,
 * `autoplay`, `muted`, `loop`, `no-stream`, `initial-page` and `page-size`. Properties: `info`,
 * `onExpired` (returns a fresh signed asset URL), `messages`, `pdf`, `getText` (a spreadsheet's
 * sheets), and `renderUnavailable` / `renderAgeGate` (return your own notice's node). Events:
 * `calmlens-load`, `calmlens-error`, `calmlens-availability-change` (detail: the availability),
 * `calmlens-age-confirm-request`, `calmlens-play`, `calmlens-ended` and `calmlens-timeupdate`
 * (detail: the position in seconds).
 */
export class CalmLensAssetElement extends BaseElement {
  static observedAttributes = [
    "src",
    "display",
    "viewer-claims",
    "alt",
    "fit",
    "aspect-ratio",
    "eager",
    "loading",
    "locale",
    "fetch-priority",
    "lens",
    "transform",
    "widths",
    "sizes",
    "no-controls",
    "autoplay",
    "muted",
    "loop",
    "no-stream",
    "initial-page",
    "page-size",
  ];

  #upgrading = false;
  #icons?: WidgetIcons;
  #classNames?: WidgetClassNames;
  #locale?: LocaleInput;
  #messages?: Partial<CalmLensMessages>;
  #stopLazy?: () => void;
  #nearViewport = false;
  #info?: ViewerAsset;
  #onExpired?: () => string | Promise<string>;
  #pdf?: PdfAssetOptions;
  #getText?: () => Promise<string>;
  #renderUnavailable?: () => Node;
  #renderAgeGate?: (props: { placeholderUrl?: string; confirm: () => void }) => Node;
  #loadKey?: string;
  #availability?: string;
  #session = new AssetSession(() => this.#render());
  #waveform?: WaveformWidget;
  #streams = new MediaStreamPlayer((media) => {
    if (!this.#onExpired) return false;
    this.#session.mediaFailed(
      {
        position: media.currentTime || 0,
        playing: !media.paused && !media.ended,
      },
      new Error(media.error?.message || "Failed to load media stream"),
    );
    return true;
  });
  #viewers = new AssetViewerMount();
  #image?: HTMLImageElement;
  #isWaiting = false;
  #pending = new PendingImage(() => this.#session.failed(new Error("Failed to load image")));

  get src(): string {
    return this.getAttribute("src") ?? "";
  }
  set src(value: string) {
    setStringAttr(this, "src", value);
  }

  get display(): AssetDisplay | undefined {
    return (this.getAttribute("display") as AssetDisplay | null) ?? undefined;
  }
  set display(value: AssetDisplay | undefined) {
    setStringAttr(this, "display", value);
  }

  get viewerClaims(): ViewerClaims | undefined {
    return claimsAttribute(this);
  }
  set viewerClaims(value: ViewerClaims | undefined) {
    setStringAttr(this, "viewer-claims", value ? JSON.stringify(value) : undefined);
  }

  get alt(): string | undefined {
    return this.getAttribute("alt") ?? undefined;
  }
  set alt(value: string | undefined) {
    setStringAttr(this, "alt", value);
  }

  get fit(): "contain" | "cover" | undefined {
    return (this.getAttribute("fit") as "contain" | "cover" | null) ?? undefined;
  }
  set fit(value: "contain" | "cover" | undefined) {
    setStringAttr(this, "fit", value);
  }

  get aspectRatio(): number | undefined {
    return numberAttribute(this, "aspect-ratio");
  }
  set aspectRatio(value: number | undefined) {
    setNumberAttr(this, "aspect-ratio", value);
  }

  get lazy(): boolean {
    return !this.hasAttribute("eager");
  }
  set lazy(value: boolean) {
    setBooleanAttr(this, "eager", !value);
  }

  get fetchPriority(): "high" | "low" | "auto" | undefined {
    return (this.getAttribute("fetch-priority") as "high" | "low" | "auto" | null) ?? undefined;
  }
  set fetchPriority(value: "high" | "low" | "auto" | undefined) {
    setStringAttr(this, "fetch-priority", value);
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

  get loading(): WidgetLoading {
    return this.getAttribute("loading") === "lazy" ? "lazy" : "eager";
  }
  set loading(value: WidgetLoading | undefined) {
    setStringAttr(this, "loading", value === "lazy" ? "lazy" : undefined);
  }

  get classNames(): WidgetClassNames | undefined {
    return this.#classNames;
  }
  set classNames(value: WidgetClassNames | undefined) {
    this.#classNames = value;
    if (!this.#upgrading) syncClassNames(this, value);
  }

  get locale(): LocaleInput | undefined {
    return this.#locale ?? (this.getAttribute("locale") || undefined);
  }
  set locale(value: LocaleInput | undefined) {
    this.#locale = value;
    if (typeof value === "string") setStringAttr(this, "locale", value);
    else if (value === undefined) this.removeAttribute("locale");
    if (!this.#upgrading) {
      syncLocaleAttributes(this, value);
      this.#rerender();
    }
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

  get stream(): boolean {
    return !this.hasAttribute("no-stream");
  }
  set stream(value: boolean) {
    setBooleanAttr(this, "no-stream", !value);
  }

  get initialPage(): number | undefined {
    return numberAttribute(this, "initial-page");
  }
  set initialPage(value: number | undefined) {
    setNumberAttr(this, "initial-page", value);
  }

  get pageSize(): number | undefined {
    return numberAttribute(this, "page-size");
  }
  set pageSize(value: number | undefined) {
    setNumberAttr(this, "page-size", value);
  }

  get messages(): Partial<CalmLensMessages> | undefined {
    return this.#messages;
  }
  set messages(value: Partial<CalmLensMessages> | undefined) {
    this.#messages = value;
    if (!this.#upgrading) this.#rerender();
  }
  get icons(): WidgetIcons | undefined {
    return this.#icons;
  }
  set icons(value: WidgetIcons | undefined) {
    this.#icons = value;
    if (!this.#upgrading) this.#rerender();
  }

  /** The asset's display info, prefetched with `getAssetInfo`, so nothing waits for `/info`. */
  get info(): ViewerAsset | undefined {
    return this.#info;
  }
  set info(value: ViewerAsset | undefined) {
    this.#info = value;
    if (!this.#upgrading) this.#render();
  }

  /** Returns a fresh asset URL from your server once a signed one expires. */
  get onExpired(): (() => string | Promise<string>) | undefined {
    return this.#onExpired;
  }
  set onExpired(value: (() => string | Promise<string>) | undefined) {
    this.#onExpired = value;
    if (!this.#upgrading) this.#render();
  }

  /** Where a document's pdf.js loads its worker, fonts and decoders from. */
  get pdf(): PdfAssetOptions | undefined {
    return this.#pdf;
  }
  set pdf(value: PdfAssetOptions | undefined) {
    this.#pdf = value;
    if (!this.#upgrading) this.#render();
  }

  /** Reads a spreadsheet's sheets yourself, such as from its text child asset. */
  get getText(): (() => Promise<string>) | undefined {
    return this.#getText;
  }
  set getText(value: (() => Promise<string>) | undefined) {
    this.#getText = value;
    if (!this.#upgrading) this.#render();
  }

  /** Returns your own unavailable notice. */
  get renderUnavailable(): (() => Node) | undefined {
    return this.#renderUnavailable;
  }
  set renderUnavailable(value: (() => Node) | undefined) {
    this.#renderUnavailable = value;
    if (!this.#upgrading) this.#rerender();
  }

  /** Returns your own age notice; call `confirm` from its reveal button. */
  get renderAgeGate():
    | ((props: { placeholderUrl?: string; confirm: () => void }) => Node)
    | undefined {
    return this.#renderAgeGate;
  }
  set renderAgeGate(value:
    | ((props: { placeholderUrl?: string; confirm: () => void }) => Node)
    | undefined,) {
    this.#renderAgeGate = value;
    if (!this.#upgrading) this.#rerender();
  }

  connectedCallback() {
    this.#upgrading = true;
    try {
      upgradeProperties(this, ASSET_PROPERTIES);
    } finally {
      this.#upgrading = false;
    }
    this.setAttribute("data-cl-widget", "asset");
    this.setAttribute("role", "figure");
    this.#render();
  }

  attributeChangedCallback() {
    if (!this.#upgrading) this.#render();
  }

  disconnectedCallback() {
    clearClassNames(this);
    clearLocaleAttributes(this);
    this.#stopLazy?.();
    this.#stopLazy = undefined;
    this.#nearViewport = false;
    this.#streams.stop();
    this.#viewers.destroy();
    this.#waveform?.destroy();
    this.#waveform = undefined;
    this.#pending.stop();
    this.#session.stop();
    this.#image = undefined;
    // Connecting again renders afresh, starting any stream again.
    this.#loadKey = undefined;
  }

  #rerender() {
    this.#loadKey = undefined;
    this.#render();
  }

  /** Shows what it can of an image that CalmLens can't serve yet. */
  #syncImage(image: HTMLImageElement, view: ImageView, isWaiting: boolean) {
    const hasChanged = image !== this.#image;
    if (!hasChanged && isWaiting === this.#isWaiting) return;
    this.#image = image;
    this.#isWaiting = isWaiting;
    if (!isWaiting) return;
    this.#pending.begin(image, view);
    if (hasFailed(image)) this.#pending.failed(image, view);
  }

  #emit(name: string, detail?: unknown) {
    dispatchElementEvent(this, name, detail);
  }

  #options() {
    const list = (name: string) =>
      this.getAttribute(name)
        ?.split(",")
        .map((value) => value.trim())
        .filter(Boolean);
    let viewerClaims: ViewerClaims | undefined;
    try {
      viewerClaims = this.hasAttribute("viewer-claims")
        ? JSON.parse(this.getAttribute("viewer-claims")!)
        : undefined;
    } catch {}
    return {
      src: this.getAttribute("src") || undefined,
      display: (this.getAttribute("display") as AssetDisplay | null) ?? undefined,
      viewerClaims,
      info: this.#info,
      alt: this.getAttribute("alt") ?? undefined,
      image: {
        lens: this.getAttribute("lens") ?? undefined,
        transform: this.getAttribute("transform") ?? undefined,
        widths: list("widths")?.map(Number),
        sizes: this.getAttribute("sizes") ?? undefined,
      },
      video: {
        controls: !this.hasAttribute("no-controls"),
        autoPlay: this.hasAttribute("autoplay"),
        muted: this.hasAttribute("muted"),
        loop: this.hasAttribute("loop"),
        stream: !this.hasAttribute("no-stream"),
      },
      icons: this.#icons,
      locale: this.locale,
      document: { initialPage: numberAttribute(this, "initial-page"), pdf: this.#pdf },
      spreadsheet: { pageSize: numberAttribute(this, "page-size"), getText: this.#getText },
      onExpired: this.#onExpired,
    } satisfies AssetOptions & { alt?: string; locale?: LocaleInput };
  }

  #render() {
    if (!this.isConnected) return;
    try {
      this.#renderBody();
      syncLocaleAttributes(this, this.locale);
      syncClassNames(this, this.#classNames);
    } catch (error) {
      renderWidgetCrashFallback(this, error);
    }
  }

  #renderBody() {
    const options = this.#options();
    if (this.loading === "lazy" && !this.#nearViewport && !options.info) {
      if (!this.#stopLazy) {
        this.#stopLazy = whenNearViewport(this, () => {
          this.#stopLazy = undefined;
          this.#nearViewport = true;
          this.#render();
        });
      }
      return;
    }
    this.#stopLazy?.();
    this.#stopLazy = undefined;
    const state = this.#session.update(options);
    this.#session.load();
    // The `alt` attribute, or the asset's own alt text once its info arrives.
    const alt = assetAlt(options.alt, state.info);
    const view = getAssetView(options, state);
    const ratio = getAssetAspectRatio(view, state.info, numberAttribute(this, "aspect-ratio"));
    this.style.aspectRatio = ratio ? String(ratio) : "";
    this.toggleAttribute("data-cl-sized", Boolean(ratio));
    const averageColor = state.info?.content?.preview?.averageColor;
    if (averageColor) this.style.setProperty("--calmlens-average-color", averageColor);
    else this.style.removeProperty("--calmlens-average-color");
    this.style.setProperty("--calmlens-fit", this.getAttribute("fit"));
    this.dataset.clKind = view.kind;
    this.toggleAttribute("aria-busy", view.kind === "pending");
    const availability = getShownAvailability(view, state);
    if (availability && availability !== this.#availability) {
      this.#availability = availability;
      this.#emit("calmlens-availability-change", availability);
    }
    const viewerOptions = getMountedViewerOptions(options, this.#session);
    const messages = resolveMessages(
      resolveLocaleMessages("uploader", this.locale, this.#messages),
    );
    const loadKey = getAssetViewKey(view);
    const lazy = !this.hasAttribute("eager");
    const syncImage = (image: HTMLImageElement) => {
      if (view.kind !== "image" && view.kind !== "website") return;
      this.#syncImage(image, getAssetImageView(view, { ...options, lazy }, state), state.waiting);
    };
    const waveformOptions = (media: HTMLMediaElement): WaveformOptions => ({
      media,
      // For its preview still, when it has one. With no peaks in its info, there are none to read.
      src: view.kind === "audio" && view.waveformUrl ? options.src : undefined,
      peaks: (view.kind === "audio" && view.peaks) || [],
      duration: state.info?.content?.durationSeconds ?? undefined,
      viewerClaims: options.viewerClaims,
      messages,
      icons: this.#icons,
      label: alt,
      trackOnly: !options.video.controls,
    });
    if (loadKey === this.#loadKey) {
      const setAttr = (node: Element, name: string, value: string | undefined) => {
        if (value === undefined) node.removeAttribute(name);
        else node.setAttribute(name, value);
      };
      const img = this.querySelector<HTMLImageElement>('img[data-cl-part="asset-content"]');
      if (img && (view.kind === "image" || view.kind === "website")) {
        img.setAttribute("alt", alt);
        setAttr(
          img,
          "sizes",
          view.srcSet
            ? (options.image.sizes ?? (this.hasAttribute("eager") ? "100vw" : "auto, 100vw"))
            : undefined,
        );
        syncImage(img);
      }
      const media = this.querySelector<HTMLMediaElement>(
        'video[data-cl-part="asset-content"], audio[data-cl-part="asset-content"]',
      );
      if (media && (view.kind === "video" || view.kind === "audio")) {
        media.controls = view.kind === "video" && (options.video.controls ?? true);
        media.autoplay = Boolean(options.video.autoPlay);
        media.muted = Boolean(options.video.muted);
        media.loop = Boolean(options.video.loop);
        setAttr(media, "aria-label", alt || undefined);
        if (view.kind === "audio") this.#waveform?.update(waveformOptions(media));
      }
      if (view.kind === "website") {
        const scroll = this.querySelector<HTMLElement>('[data-cl-part="asset-scroll"]');
        if (scroll) {
          setAttr(
            scroll,
            "aria-label",
            alt ||
              (view.link
                ? new URL(view.link).host
                : state.info?.name ||
                  messages.openWebsite.replace(/\{host\}/g, "").trim() ||
                  undefined),
          );
        }
      }
      // The same content: a viewer takes the latest options (such as a fresh asset URL).
      if (isMountedViewerKind(view.kind)) {
        this.#viewers.update(
          this.querySelector('[data-cl-part="asset-viewer"]') as HTMLElement,
          view.kind,
          viewerOptions,
        );
      }
      return;
    }
    this.#loadKey = loadKey;
    this.dataset.clState = "loading";
    delete this.dataset.clInstant;
    this.#viewers.destroy();
    this.#waveform?.destroy();
    this.#waveform = undefined;
    this.#pending.stop();
    const loaded = (instant = false) => {
      this.#session.loaded();
      if (this.dataset.clState === "loaded") return;
      if (instant) {
        this.dataset.clInstant = "";
        this.querySelector(':scope > [data-cl-part="asset-placeholder"]')?.remove();
      }
      this.dataset.clState = "loaded";
      this.#emit("calmlens-load");
    };
    const placeholderUrl = "placeholderUrl" in view ? view.placeholderUrl : undefined;
    const placeholder = drawPlaceholder(pageDraw, view);
    const draw = () =>
      drawAssetContent(pageDraw, view, {
        alt,
        messages,
        icons: this.#icons,
        name: state.info?.name ?? undefined,
        sizes: options.image.sizes,
        lazy,
        fetchPriority: this.getAttribute("fetch-priority") ?? undefined,
        duration: state.info?.content?.durationSeconds ?? undefined,
        ...options.video,
      });
    const present = (...nodes: Child[]) =>
      this.replaceChildren(...nodes.filter((node): node is Node | string => Boolean(node)));
    const part = <E extends HTMLElement>(name: string) =>
      this.querySelector<E>(`[data-cl-part="${name}"]`) as E;

    if (view.kind === "unavailable") {
      this.dataset.clState = "error";
      this.#emit("calmlens-error", state.error ?? new Error("Asset is not available"));
      const own = this.#renderUnavailable?.();
      present(...(own ? [own] : draw()));
    } else if (view.kind === "age-restricted") {
      const confirm = () => this.#emit("calmlens-age-confirm-request");
      if (this.#renderAgeGate) {
        present(placeholder, this.#renderAgeGate({ placeholderUrl, confirm }));
      } else {
        present(placeholder, ...draw());
        part("asset-notice").querySelector("button")?.addEventListener("click", confirm);
      }
    } else if (view.kind === "image" || view.kind === "website") {
      const startedAt = performance.now();
      present(placeholder, ...draw());
      const content = part<HTMLImageElement>("asset-content");
      content.addEventListener("load", () => {
        if (!this.#pending.waiting) loaded(performance.now() - startedAt < INSTANT_LOAD_MS);
      });
      content.addEventListener("error", () => {
        if (this.#pending.waiting) return;
        if (this.#isWaiting) {
          this.#pending.failed(content, getAssetImageView(view, { ...options, lazy }, state));
        } else this.#session.failed(new Error("Failed to load image"));
      });
      syncImage(content);
      if (!state.waiting && isImageReady(content)) loaded(true);
    } else if (view.kind === "video" || view.kind === "audio") {
      const content = draw();
      const media = content.at(-1) as HTMLMediaElement;
      listenToPlayer(media, this.#streams, {
        onLoad: () => {
          this.#session.mediaLoaded(media);
          this.dataset.clState = "loaded";
          this.#emit("calmlens-load");
        },
        onError: () =>
          this.#session.mediaFailed(
            { position: media.currentTime || 0, playing: !media.paused && !media.ended },
            new Error(media.error?.message || "Failed to load media"),
          ),
        onPlay: () => this.#emit("calmlens-play"),
        onEnded: () => this.#emit("calmlens-ended"),
        onTimeUpdate: () => this.#emit("calmlens-timeupdate", media.currentTime),
      });
      present(...content);
      const waveform = this.querySelector<HTMLElement>('[data-cl-widget="waveform"]');
      if (waveform) this.#waveform = createWaveform(waveform, waveformOptions(media));
    } else if (isMountedViewerKind(view.kind)) {
      present(...draw());
      this.#viewers.update(part("asset-viewer"), view.kind, viewerOptions, (viewerState, error) => {
        if (viewerState === "loading") return;
        if (viewerState === "loaded") this.#session.loaded();
        this.dataset.clState = viewerState;
        this.#emit(
          viewerState === "loaded" ? "calmlens-load" : "calmlens-error",
          viewerState === "error" ? (error ?? new Error("Viewer failed to load")) : undefined,
        );
      });
    } else if (view.kind === "file") {
      present(...draw());
      part("asset-file").replaceChildren(
        createFileIconSvg({ family: view.icon, extension: "" }, ASSET_FILE_ICON_SIZE, this.#icons),
      );
    } else {
      present(placeholder);
    }
    // A video or audio stream plays through the element just rendered.
    this.#streams.update(this.querySelector<HTMLMediaElement>("video, audio"), view);
  }
}

/** Any asset, for `attach`. The server shows it when given its `info`. */
export const assetWidget: AttachableWidget<
  ElementOptions<CalmLensAssetElement, (typeof ASSET_PROPERTIES)[number], "src">,
  CalmLensAssetElement
> = /* @__PURE__ */ createElementWidget({
  name: "asset",
  element: CalmLensAssetElement,
  optionNames: ASSET_PROPERTIES,
  preview: ({ lens, transform, widths, sizes, ...options }) =>
    renderAssetPreview({
      ...options,
      image: { lens, transform, widths, sizes },
      video: options,
      document: options,
      spreadsheet: options,
    }),
});
