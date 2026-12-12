// Web components for uploads, assets and comments, for plain HTML, Angular, Solid, Lit and any
// other UI library: `<calmlens-uploader>`, `<calmlens-asset>`, the asset viewers and
// `<calmlens-comments>`. Importing this module defines them all. They render into the page (no
// shadow DOM), so the stylesheet and your own CSS apply.

import type { AssetAvailability, ViewerClaims } from "./client/CalmLensTypes";
import {
  type AssetDisplay,
  type AssetOptions,
  AssetSession,
  assetAlt,
  getAssetAspectRatio,
  getAssetView,
  getAssetViewKey,
  getPeakHeights,
  getPlayedPercent,
  INSTANT_LOAD_MS,
  isImageReady,
} from "./ui/Asset";
import {
  AssetViewerMount,
  getMountedViewerOptions,
  isMountedViewerKind,
} from "./ui/AssetViewerMount";
import type {
  CalmLensUpload,
  UploadControllerOptions,
  UploadItem,
  UploadSnapshot,
} from "./ui/BrowserUpload";
import { renderFileIconSvg } from "./ui/FileIcons";
import { createIcon, type WidgetIcons } from "./ui/Icons";
import { MediaStreamPlayer } from "./ui/MediaStream";
import {
  type CalmLensMessages,
  describeUploader,
  describeUploadItem,
  formatMessage,
  isUploadItemBusy,
  resolveMessages,
} from "./ui/Messages";
import { ASSET_FILE_ICON_SIZE } from "./ui/Props";
import type { SiteTheme, SiteThemeFont } from "./ui/SiteTheme";
import { createUploadController, type UploadController } from "./ui/UploadController";
import { syncUploaderTheme, uploaderThemeKey } from "./ui/UploaderTheme";
import type { PdfAssetOptions, ViewerAsset } from "./ui/viewers";

export * from "./comments/Elements";
export * from "./media/Elements";
export * from "./ui";
export type {
  CalmLensUpload,
  UploadControllerOptions,
  UploaderProps,
  UploadItem,
  UploadSnapshot,
} from "./ui/BrowserUpload";
export { createUploadController } from "./ui/BrowserUpload";
export * from "./viewers/Elements";

/** The `detail` of each event the elements dispatch. */
export interface CalmLensElementEvents {
  "calmlens-uploaded": CalmLensUpload;
  "calmlens-rejected": UploadItem;
  "calmlens-failed": UploadItem;
  "calmlens-removed": UploadItem;
  "calmlens-change": UploadSnapshot;
  "calmlens-load": undefined;
  "calmlens-error": undefined;
  "calmlens-availability-change": AssetAvailability;
  "calmlens-age-confirm-request": undefined;
  "calmlens-play": undefined;
  "calmlens-ended": undefined;
  "calmlens-timeupdate": number;
}

type Child = Node | string | false | null | undefined;

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Record<string, string | number | boolean | undefined> = {},
  children: Child[] = [],
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined || value === false) continue;
    node.setAttribute(name, value === true ? "" : String(value));
  }
  for (const child of children) if (child) node.append(child);
  return node;
};

/** A row's file-type icon, from the SDK's own SVG markup. */
const fileThumbnail = (svg: string) => {
  const thumbnail = el("span", {
    class: "calmlens-upload__thumb",
    "data-kind": "file",
    "aria-hidden": "true",
  });
  thumbnail.innerHTML = svg;
  return thumbnail;
};

const numberAttribute = (element: Element, name: string) => {
  const value = element.getAttribute(name);
  return value === null || value === "" ? undefined : Number(value);
};

/**
 * Moves properties set on an element before it was defined onto its setters. Until then they're
 * plain own properties, which would hide the class's accessors.
 */
const upgradeProperties = (element: HTMLElement, names: string[]) => {
  const record = element as unknown as Record<string, unknown>;
  for (const name of names) {
    if (!Object.hasOwn(element, name)) continue;
    const value = record[name];
    delete record[name];
    record[name] = value;
  }
};

// SSR and workers have no custom elements; the classes are only defined where they can run.
const BaseElement = (
  typeof HTMLElement === "undefined" ? class {} : HTMLElement
) as typeof HTMLElement;

interface UploadRow {
  element: HTMLLIElement;
  progress: HTMLProgressElement;
  status: HTMLParagraphElement;
  chooseAnother: HTMLButtonElement;
  retry: HTMLButtonElement;
  remove: HTMLButtonElement;
}

/**
 * `<calmlens-uploader uploader-id="…" token-url="/api/upload-token">` uploads through an
 * uploader and dispatches `calmlens-uploaded` with `{ assetId, status, file }` for each
 * finished upload. Attributes: `uploader-id`, `token-url`, `accept`, `max-file-size`
 * (bytes), `no-auto-upload`, `multiple`, `max-files`, `disabled`, `capture`, `camera` and
 * `base-url`. Set the `token`, `upload`, `checkStatus`, `checkUpload`, `messages`, `theme` (your site's theme) and
 * `controller` properties from script for anything an attribute can't hold.
 */
export class CalmLensUploaderElement extends BaseElement {
  static observedAttributes = [
    "uploader-id",
    "token-url",
    "accept",
    "max-file-size",
    "no-auto-upload",
    "multiple",
    "max-files",
    "disabled",
    "capture",
    "camera",
    "base-url",
    "cdn-base-url",
  ];

  #token?: UploadControllerOptions["token"];
  #upload?: UploadControllerOptions["upload"];
  #checkStatus?: UploadControllerOptions["checkStatus"];
  #checkUpload?: UploadControllerOptions["checkUpload"];
  #createClient?: UploadControllerOptions["createClient"];
  #icons?: WidgetIcons;
  #messages?: Partial<CalmLensMessages>;
  #theme?: SiteTheme | null;
  #font?: SiteThemeFont;
  /** Removes the theme applied, and the key it was applied for. */
  #themeApplied?: { key: string; remove: () => void };
  #controller?: UploadController<File>;
  /** Whether `controller` was set from script, so its options and uploads aren't this element's. */
  #external = false;
  #unsubscribe?: () => void;
  #dragging = false;
  #input?: HTMLInputElement;
  #cameraInput?: HTMLInputElement;
  #rows = new Map<string, UploadRow>();

  /** The upload token, or a function returning one per file, instead of `token-url`. */
  get token(): UploadControllerOptions["token"] {
    return this.#token;
  }
  set token(value: UploadControllerOptions["token"]) {
    this.#token = value;
    this.#updateOptions();
  }

  /** Uploads each file your own way instead of through `uploader-id`. */
  get upload(): UploadControllerOptions["upload"] {
    return this.#upload;
  }
  set upload(value: UploadControllerOptions["upload"]) {
    this.#upload = value;
    this.#updateOptions();
  }

  /** Checks a pending upload made with `upload`. */
  get checkStatus(): UploadControllerOptions["checkStatus"] {
    return this.#checkStatus;
  }
  set checkStatus(value: UploadControllerOptions["checkStatus"]) {
    this.#checkStatus = value;
    this.#updateOptions();
  }

  /** Checks a finished upload before it counts: return a message to refuse it. */
  get checkUpload(): UploadControllerOptions["checkUpload"] {
    return this.#checkUpload;
  }
  set checkUpload(value: UploadControllerOptions["checkUpload"]) {
    this.#checkUpload = value;
    this.#updateOptions();
  }

  /** Creates the client for each upload, for example a `MockCalmLensAppClient` in tests. */
  get createClient(): UploadControllerOptions["createClient"] {
    return this.#createClient;
  }
  set createClient(value: UploadControllerOptions["createClient"]) {
    this.#createClient = value;
    this.#updateOptions();
  }

  get messages(): Partial<CalmLensMessages> | undefined {
    return this.#messages;
  }
  set messages(value: Partial<CalmLensMessages> | undefined) {
    this.#messages = value;
    this.#render();
  }
  get icons(): WidgetIcons | undefined {
    return this.#icons;
  }
  set icons(value: WidgetIcons | undefined) {
    this.#icons = value;
    this.#render();
  }

  /**
   * The site's theme, as the comments widget draws it: its colours are worked out for contrast,
   * and the uploader draws its own background with them. Leave it unset for the theme of the
   * uploader's site, which the element reads once connected, or set `null` for none.
   */
  get theme(): SiteTheme | null | undefined {
    return this.#theme;
  }
  set theme(value: SiteTheme | null | undefined) {
    this.#theme = value;
    this.#syncTheme();
  }

  /** The theme's font (`null` for your page's), in place of the site's. */
  get font(): SiteThemeFont | undefined {
    return this.#font;
  }
  set font(value: SiteThemeFont | undefined) {
    this.#font = value;
    this.#syncTheme();
  }

  /** Applies the theme again when it, or the uploader whose own it reads, changed. */
  #syncTheme() {
    if (!this.isConnected) return;
    const options = { theme: this.#theme, font: this.#font };
    const { uploaderId, baseUrl } = this.controller.options;
    const key = `${uploaderThemeKey(options)} ${uploaderId} ${baseUrl}`;
    if (this.#themeApplied?.key === key) return;
    this.#themeApplied?.remove();
    const controller = this.controller;
    this.#themeApplied = {
      key,
      remove: syncUploaderTheme(this, options, () => controller.loadTheme()),
    };
  }

  /**
   * The upload queue, for reading items or calling `start`, `retry`, `remove` and `clear`. Set it
   * to show a queue your script created; its own options then apply instead of the attributes.
   */
  get controller(): UploadController<File> {
    this.#controller ??= createUploadController(this.#options());
    return this.#controller;
  }
  set controller(value: UploadController<File>) {
    if (value === this.#controller) return;
    this.#unsubscribe?.();
    if (!this.#external) this.#controller?.clear();
    this.#controller = value;
    this.#external = true;
    if (this.isConnected) {
      this.#subscribe();
      this.#render();
    }
  }

  #updateOptions() {
    if (!this.#external) this.#controller?.setOptions(this.#options());
  }

  #subscribe() {
    this.#unsubscribe = this.controller.subscribe((snapshot) => {
      this.#renderItems();
      this.dispatchEvent(new CustomEvent("calmlens-change", { detail: snapshot }));
    });
  }

  #options(): UploadControllerOptions {
    const emit = <K extends keyof CalmLensElementEvents>(
      type: K,
      detail: CalmLensElementEvents[K],
    ) => this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true }));
    return {
      uploaderId: this.getAttribute("uploader-id") ?? undefined,
      upload: this.upload,
      checkStatus: this.checkStatus,
      checkUpload: this.checkUpload,
      createClient: this.createClient,
      token: this.token,
      tokenUrl: this.getAttribute("token-url") ?? undefined,
      accept: this.getAttribute("accept") ?? undefined,
      maxFileSize: numberAttribute(this, "max-file-size"),
      autoUpload: !this.hasAttribute("no-auto-upload"),
      multiple: this.hasAttribute("multiple"),
      maxFiles: numberAttribute(this, "max-files"),
      baseUrl: this.getAttribute("base-url") ?? undefined,
      cdnBaseUrl: this.getAttribute("cdn-base-url") ?? undefined,
      // The site's human check shows below the uploader, in the colour scheme the theme applied.
      element: () => this,
      onUploaded: (upload) => emit("calmlens-uploaded", upload),
      onRejected: (item) => emit("calmlens-rejected", item),
      onFailed: (item) => emit("calmlens-failed", item),
      onRemoved: (item) => emit("calmlens-removed", item),
    };
  }

  connectedCallback() {
    upgradeProperties(this, [
      "token",
      "upload",
      "checkStatus",
      "checkUpload",
      "createClient",
      "icons",
      "messages",
      "theme",
      "font",
      "controller",
    ]);
    this.classList.add("calmlens-uploader");
    this.#subscribe();
    this.#render();
  }

  disconnectedCallback() {
    this.#themeApplied?.remove();
    this.#themeApplied = undefined;
    this.#unsubscribe?.();
    if (!this.#external) this.controller.clear();
  }

  attributeChangedCallback() {
    this.#updateOptions();
    if (this.isConnected) this.#render();
  }

  #render() {
    if (!this.isConnected) return;
    this.#updateOptions();
    this.#syncTheme();
    const { accept, multiple } = this.controller.options;
    const messages = resolveMessages(this.#messages);
    const disabled = this.hasAttribute("disabled");
    const view = describeUploader(this.controller.getSnapshot(), this.controller.options, messages);
    const input = el("input", {
      type: "file",
      hidden: true,
      accept,
      multiple,
      capture: this.getAttribute("capture") ?? undefined,
      disabled,
    });
    this.#input = input;
    input.addEventListener("change", () => {
      if (input.files) this.controller.addFiles(input.files);
      input.value = "";
    });
    const button = el(
      "button",
      { type: "button", class: "calmlens-button", "data-variant": "outline", disabled },
      [view.chooseLabel],
    );
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      this.#openPicker();
    });
    const camera = this.hasAttribute("camera");
    const cameraInput = camera
      ? el("input", {
          type: "file",
          hidden: true,
          accept,
          capture: "environment",
          disabled,
          "data-camera": "",
        })
      : undefined;
    this.#cameraInput = cameraInput;
    cameraInput?.addEventListener("change", () => {
      if (cameraInput.files) this.controller.addFiles(cameraInput.files);
      cameraInput.value = "";
    });
    const cameraButton = camera
      ? el(
          "button",
          {
            type: "button",
            class: "calmlens-button calmlens-camera-button",
            "data-variant": "outline",
            disabled,
          },
          [createIcon("camera", this.#icons), messages.useCamera],
        )
      : undefined;
    cameraButton?.addEventListener("click", (event) => {
      event.stopPropagation();
      if (!this.hasAttribute("disabled")) this.#cameraInput?.click();
    });
    const title = el("p", { class: "calmlens-dropzone__title" }, [messages.dropzoneTitle]);
    const zone = el("div", { class: "calmlens-dropzone", "data-disabled": disabled }, [
      el("span", { class: "calmlens-dropzone__icon" }, [createIcon("upload", this.#icons)]),
      el("div", { class: "calmlens-dropzone__text" }, [
        title,
        view.hint && el("p", { class: "calmlens-dropzone__hint" }, [view.hint]),
      ]),
      el("div", { class: "calmlens-dropzone__actions" }, [button, cameraButton]),
    ]);
    const setDragging = (dragging: boolean) => {
      this.#dragging = dragging;
      zone.toggleAttribute("data-dragging", dragging);
      title.textContent = dragging ? messages.dropzoneTitleDragging : messages.dropzoneTitle;
    };
    const onDragOver = (event: DragEvent) => {
      event.preventDefault();
      if (!this.hasAttribute("disabled") && !this.#dragging) setDragging(true);
    };
    zone.addEventListener("click", () => this.#openPicker());
    zone.addEventListener("dragover", onDragOver);
    zone.addEventListener("dragenter", onDragOver);
    zone.addEventListener("dragleave", (event) => {
      if (!zone.contains(event.relatedTarget as Node | null)) setDragging(false);
    });
    zone.addEventListener("drop", (event) => {
      event.preventDefault();
      setDragging(false);
      if (!this.hasAttribute("disabled") && event.dataTransfer) {
        this.controller.addFiles(event.dataTransfer.files);
      }
    });
    zone.addEventListener("paste", (event) => {
      const files = event.clipboardData?.files;
      if (!this.hasAttribute("disabled") && files?.length) this.controller.addFiles(files);
    });
    this.#rows.clear();
    const nodes: HTMLElement[] = [zone, input];
    if (cameraInput) nodes.push(cameraInput);
    nodes.push(el("ul", { class: "calmlens-uploads", hidden: true }));
    this.replaceChildren(...nodes);
    this.#renderItems();
  }

  #openPicker() {
    if (!this.hasAttribute("disabled")) this.#input?.click();
  }

  #createRow(item: UploadItem<File>, view: ReturnType<typeof describeUploadItem>): UploadRow {
    const thumbnail = item.previewUrl
      ? el("img", { class: "calmlens-upload__thumb", src: item.previewUrl, alt: "" })
      : fileThumbnail(view.fileIcon);
    const progress = el("progress", { class: "calmlens-progress", max: 100 });
    const status = el("p", { class: "calmlens-upload__message", role: "status" });
    const chooseAnother = el("button", {
      type: "button",
      class: "calmlens-button",
      "data-variant": "outline",
      "data-size": "small",
    });
    chooseAnother.addEventListener("click", () => this.#openPicker());
    const retry = el("button", { type: "button", class: "calmlens-icon-button" }, [
      createIcon("retry", this.#icons),
    ]);
    retry.addEventListener("click", () => this.controller.retry(item.key));
    const remove = el("button", { type: "button", class: "calmlens-icon-button" }, [
      createIcon("remove", this.#icons),
    ]);
    remove.addEventListener("click", () => {
      const current = this.controller.getSnapshot().items.find((other) => other.key === item.key);
      if (current && isUploadItemBusy(current)) this.controller.cancel(item.key);
      else this.controller.remove(item.key);
    });
    const element = el("li", { class: "calmlens-upload", "data-key": item.key }, [
      thumbnail,
      el("div", { class: "calmlens-upload__body" }, [
        el("span", { class: "calmlens-upload__name" }, [item.file.name]),
        el("span", { class: "calmlens-upload__size" }, [view.size]),
        progress,
        status,
      ]),
      el("div", { class: "calmlens-upload__actions" }, [chooseAnother, retry, remove]),
    ]);
    return { element, progress, status, chooseAnother, retry, remove };
  }

  #renderItems() {
    const list = this.querySelector<HTMLUListElement>(":scope > .calmlens-uploads");
    const zone = this.querySelector<HTMLElement>(":scope > .calmlens-dropzone");
    if (!list || !zone) return;

    const messages = resolveMessages(this.#messages);
    const snapshot = this.controller.getSnapshot();
    const view = describeUploader(snapshot, this.controller.options, messages);
    const disabled = this.hasAttribute("disabled");
    const active = this.ownerDocument.activeElement;
    const focusIndex = [...this.#rows.values()].findIndex((row) => row.element.contains(active));
    const pickerFocused = zone.contains(active);

    zone.hidden = !view.showDropzone;
    list.hidden = snapshot.items.length === 0;
    // The controller appends new items and retains the order of surviving items.
    const keys = new Set(snapshot.items.map((item) => item.key));
    for (const [key, row] of this.#rows) {
      if (keys.has(key)) continue;
      row.element.remove();
      this.#rows.delete(key);
    }

    for (const item of snapshot.items) {
      const itemView = describeUploadItem(item, messages, this.#icons);
      let row = this.#rows.get(item.key);
      if (!row) {
        row = this.#createRow(item, itemView);
        this.#rows.set(item.key, row);
        list.append(row.element);
      }
      row.element.dataset.stage = item.stage;
      if (itemView.outcome) row.element.dataset.outcome = itemView.outcome;
      else delete row.element.dataset.outcome;
      row.progress.hidden = !itemView.busy;
      row.progress.setAttribute("aria-label", itemView.message);
      if (itemView.progressPercent === undefined) row.progress.removeAttribute("value");
      else row.progress.value = itemView.progressPercent;
      row.status.hidden = !itemView.message;
      if (row.status.textContent !== itemView.message) row.status.textContent = itemView.message;
      row.chooseAnother.hidden = view.showDropzone;
      row.chooseAnother.disabled = disabled;
      if (row.chooseAnother.textContent !== messages.chooseAnother)
        row.chooseAnother.textContent = messages.chooseAnother;
      row.retry.hidden = !itemView.canRetry;
      row.retry.setAttribute("aria-label", messages.retry);
      row.retry.title = messages.retry;
      row.remove.setAttribute("aria-label", itemView.removeLabel);
      row.remove.title = itemView.removeLabel;
    }

    if (pickerFocused && zone.hidden) {
      this.#rows.values().next().value?.chooseAnother.focus();
    } else if (
      focusIndex >= 0 &&
      active instanceof HTMLButtonElement &&
      (!list.contains(active) || active.hidden || active.disabled)
    ) {
      const rows = [...this.#rows.values()];
      const fallback = rows[Math.min(focusIndex, rows.length - 1)]?.remove;
      (fallback ?? zone.querySelector("button"))?.focus();
    }
  }
}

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

  #icons?: WidgetIcons;
  #messages?: Partial<CalmLensMessages>;
  #info?: ViewerAsset;
  #onExpired?: () => string | Promise<string>;
  #pdf?: PdfAssetOptions;
  #getText?: () => Promise<string>;
  #renderUnavailable?: () => Node;
  #renderAgeGate?: (props: { placeholderUrl?: string; confirm: () => void }) => Node;
  #loadKey?: string;
  #availability?: string;
  #session = new AssetSession(() => this.#render());
  #streams = new MediaStreamPlayer((media) => {
    this.#session.mediaFailed({
      position: media.currentTime || 0,
      playing: !media.paused && !media.ended,
    });
    return true;
  });
  #viewers = new AssetViewerMount();

  get messages(): Partial<CalmLensMessages> | undefined {
    return this.#messages;
  }
  set messages(value: Partial<CalmLensMessages> | undefined) {
    this.#messages = value;
    this.#rerender();
  }
  get icons(): WidgetIcons | undefined {
    return this.#icons;
  }
  set icons(value: WidgetIcons | undefined) {
    this.#icons = value;
    this.#rerender();
  }

  /** The asset's display info, prefetched with `getAssetInfo`, so nothing waits for `/info`. */
  get info(): ViewerAsset | undefined {
    return this.#info;
  }
  set info(value: ViewerAsset | undefined) {
    this.#info = value;
    this.#render();
  }

  /** Returns a fresh asset URL from your server once a signed one expires. */
  get onExpired(): (() => string | Promise<string>) | undefined {
    return this.#onExpired;
  }
  set onExpired(value: (() => string | Promise<string>) | undefined) {
    this.#onExpired = value;
    this.#render();
  }

  /** Where a document's pdf.js loads its worker, fonts and decoders from. */
  get pdf(): PdfAssetOptions | undefined {
    return this.#pdf;
  }
  set pdf(value: PdfAssetOptions | undefined) {
    this.#pdf = value;
    this.#render();
  }

  /** Reads a spreadsheet's sheets yourself, such as from its text child asset. */
  get getText(): (() => Promise<string>) | undefined {
    return this.#getText;
  }
  set getText(value: (() => Promise<string>) | undefined) {
    this.#getText = value;
    this.#render();
  }

  /** Returns your own unavailable notice. */
  get renderUnavailable(): (() => Node) | undefined {
    return this.#renderUnavailable;
  }
  set renderUnavailable(value: (() => Node) | undefined) {
    this.#renderUnavailable = value;
    this.#rerender();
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
    this.#rerender();
  }

  connectedCallback() {
    upgradeProperties(this, [
      "icons",
      "messages",
      "info",
      "onExpired",
      "pdf",
      "getText",
      "renderUnavailable",
      "renderAgeGate",
    ]);
    this.classList.add("calmlens-asset");
    this.setAttribute("role", "figure");
    this.#render();
  }

  attributeChangedCallback() {
    this.#render();
  }

  disconnectedCallback() {
    this.#streams.stop();
    this.#viewers.destroy();
    // Connecting again renders afresh, starting any stream again.
    this.#loadKey = undefined;
  }

  #rerender() {
    this.#loadKey = undefined;
    this.#render();
  }

  #emit(name: string, detail?: unknown) {
    this.dispatchEvent(new CustomEvent(name, { bubbles: true, detail }));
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
      document: { initialPage: numberAttribute(this, "initial-page"), pdf: this.#pdf },
      spreadsheet: { pageSize: numberAttribute(this, "page-size"), getText: this.#getText },
      onExpired: this.#onExpired,
    } satisfies AssetOptions & { alt?: string };
  }

  #render() {
    if (!this.isConnected) return;
    const options = this.#options();
    const state = this.#session.update(options);
    this.#session.load();
    // The `alt` attribute, or the asset's own alt text once its info arrives.
    const alt = assetAlt(options.alt, state.info);
    const view = getAssetView(options, state);
    const ratio = getAssetAspectRatio(view, state.info, numberAttribute(this, "aspect-ratio"));
    this.style.aspectRatio = ratio ? String(ratio) : "";
    this.toggleAttribute("data-sized", Boolean(ratio));
    const averageColor = state.info?.content?.preview?.averageColor;
    if (averageColor) this.style.setProperty("--calmlens-average-color", averageColor);
    else this.style.removeProperty("--calmlens-average-color");
    this.style.setProperty("--calmlens-fit", this.getAttribute("fit"));
    this.dataset.kind = view.kind;
    this.toggleAttribute("aria-busy", view.kind === "pending");
    const availability =
      view.kind === "unavailable"
        ? "unavailable"
        : view.kind === "age-restricted"
          ? "age-restricted"
          : view.kind === "pending"
            ? undefined
            : "available";
    if (availability && availability !== this.#availability) {
      this.#availability = availability;
      this.#emit("calmlens-availability-change", availability);
    }
    const viewerOptions = getMountedViewerOptions(options, this.#session);
    const loadKey = `${getAssetViewKey(view)} ${alt} ${options.image.sizes} ${options.video.controls}`;
    if (loadKey === this.#loadKey) {
      // The same content: a viewer takes the latest options (such as a fresh asset URL).
      if (isMountedViewerKind(view.kind)) {
        this.#viewers.update(
          this.querySelector(".calmlens-asset__viewer") as HTMLElement,
          view.kind,
          viewerOptions,
        );
      }
      return;
    }
    this.#loadKey = loadKey;
    this.dataset.state = "loading";
    delete this.dataset.instant;
    this.#viewers.destroy();

    const messages = resolveMessages(this.#messages);
    const loaded = (instant = false) => {
      this.#session.loaded();
      if (this.dataset.state === "loaded") return;
      if (instant) {
        this.dataset.instant = "";
        this.querySelector(":scope > .calmlens-asset__placeholder")?.remove();
      }
      this.dataset.state = "loaded";
      this.#emit("calmlens-load");
    };
    const placeholderUrl = "placeholderUrl" in view ? view.placeholderUrl : undefined;
    const placeholder = placeholderUrl
      ? el("img", {
          class: "calmlens-asset__placeholder",
          src: placeholderUrl,
          alt: "",
          "aria-hidden": "true",
        })
      : undefined;
    const notice = (children: Child[]) => el("div", { class: "calmlens-asset__notice" }, children);
    const playable = (media: HTMLMediaElement) => {
      media.addEventListener("loadedmetadata", () => {
        this.#session.mediaLoaded(media);
        this.dataset.state = "loaded";
        this.#emit("calmlens-load");
      });
      media.addEventListener("error", () => {
        if (this.#streams.recover(media)) return;
        this.#session.mediaFailed({
          position: media.currentTime || 0,
          playing: !media.paused && !media.ended,
        });
      });
      media.addEventListener("play", () => this.#emit("calmlens-play"));
      media.addEventListener("ended", () => this.#emit("calmlens-ended"));
      media.addEventListener("timeupdate", () =>
        this.#emit("calmlens-timeupdate", media.currentTime),
      );
      return media;
    };
    const image = (shown: Extract<typeof view, { kind: "image" | "website" }>) => {
      const startedAt = performance.now();
      const content = el("img", {
        class: "calmlens-asset__content",
        src: shown.src,
        srcset: shown.srcSet,
        sizes: shown.srcSet
          ? (options.image.sizes ?? (this.hasAttribute("eager") ? "100vw" : "auto, 100vw"))
          : undefined,
        alt,
        width: shown.width,
        height: shown.height,
        loading: this.hasAttribute("eager") ? undefined : "lazy",
        decoding: "async",
        fetchpriority: this.getAttribute("fetch-priority") ?? undefined,
      });
      content.addEventListener("load", () =>
        loaded(performance.now() - startedAt < INSTANT_LOAD_MS),
      );
      content.addEventListener("error", () => this.#session.failed());
      return content;
    };
    const present = (...nodes: (Node | undefined)[]) =>
      this.replaceChildren(...nodes.filter((node): node is Node => node !== undefined));

    if (view.kind === "unavailable") {
      this.dataset.state = "error";
      this.#emit("calmlens-error");
      present(
        this.#renderUnavailable?.() ??
          notice([
            el("p", {}, [
              createIcon("unavailable", this.#icons),
              el("span", { class: "calmlens-asset__label" }, [messages.unavailable]),
            ]),
          ]),
      );
    } else if (view.kind === "age-restricted") {
      const confirm = () => this.#emit("calmlens-age-confirm-request");
      if (this.#renderAgeGate) {
        present(placeholder, this.#renderAgeGate({ placeholderUrl, confirm }));
      } else {
        const reveal = el("button", { type: "button", class: "calmlens-button" }, [
          messages.reveal,
        ]);
        reveal.addEventListener("click", confirm);
        present(
          placeholder,
          notice([
            el("strong", {}, [messages.sensitiveTitle]),
            el("p", {}, [messages.sensitiveBody]),
            reveal,
          ]),
        );
      }
    } else if (view.kind === "pending") {
      present(placeholder);
    } else if (view.kind === "image") {
      const content = image(view);
      present(placeholder, content);
      if (isImageReady(content)) loaded(true);
    } else if (view.kind === "website") {
      const bar = view.link
        ? el("div", { class: "calmlens-asset__bar" }, [
            el(
              "a",
              {
                class: "calmlens-button",
                href: view.link,
                target: "_blank",
                rel: "noopener noreferrer nofollow",
              },
              [formatMessage(messages.openWebsite, { host: new URL(view.link).host })],
            ),
          ])
        : undefined;
      const content = image(view);
      present(
        placeholder,
        bar,
        el(
          "div",
          {
            class: "calmlens-asset__scroll",
            role: "region",
            "aria-label": alt || undefined,
            tabindex: 0,
          },
          [content],
        ),
      );
      if (isImageReady(content)) loaded(true);
    } else if (view.kind === "video") {
      present(
        playable(
          el(
            "video",
            {
              class: "calmlens-asset__content",
              // A stream sets the element's source itself.
              src: view.stream ? undefined : view.src,
              poster: view.poster,
              controls: options.video.controls,
              autoplay: options.video.autoPlay,
              muted: options.video.muted,
              loop: options.video.loop,
              playsinline: true,
              preload: "metadata",
              // The captions come from the CDN, another origin: a track loads only through CORS.
              crossorigin: view.captions ? "anonymous" : undefined,
              "aria-label": alt || undefined,
            },
            [
              view.captions &&
                el("track", {
                  kind: "captions",
                  src: view.captions.src,
                  srclang: view.captions.language,
                  label: messages.captions,
                  default: true,
                }),
            ],
          ),
        ),
      );
    } else if (view.kind === "audio") {
      const audio = playable(
        el("audio", {
          class: "calmlens-asset__content",
          src: view.stream ? undefined : view.src,
          controls: options.video.controls,
          autoplay: options.video.autoPlay,
          muted: options.video.muted,
          loop: options.video.loop,
          preload: "metadata",
          "aria-label": alt || undefined,
        }),
      );
      const progress = view.peaks && waveformProgress(view.peaks);
      if (progress) {
        audio.addEventListener("timeupdate", () => {
          const played = getPlayedPercent(audio);
          progress.setAttribute("aria-valuenow", String(played));
          progress.style.setProperty("--calmlens-played", `${played}%`);
        });
      }
      const waveform =
        view.waveformUrl || progress
          ? el("div", { class: "calmlens-asset__waveform" }, [
              view.waveformUrl &&
                el("img", {
                  class: "calmlens-asset__wave",
                  src: view.waveformUrl,
                  alt: "",
                  "aria-hidden": "true",
                }),
              progress,
            ])
          : undefined;
      present(waveform, audio);
    } else if (isMountedViewerKind(view.kind)) {
      const root = el("div", { class: "calmlens-asset__viewer" });
      present(root);
      this.#viewers.update(root, view.kind, viewerOptions, (viewerState) => {
        if (viewerState === "loading") return;
        this.dataset.state = viewerState;
        this.#emit(viewerState === "loaded" ? "calmlens-load" : "calmlens-error");
      });
    } else if (view.kind === "file") {
      const file = el("span", {
        class: "calmlens-asset__file",
        role: "img",
        "aria-label": alt || undefined,
        "aria-hidden": alt ? undefined : "true",
      });
      file.innerHTML = renderFileIconSvg(
        { family: view.icon, extension: "" },
        ASSET_FILE_ICON_SIZE,
        this.#icons,
      );
      present(file);
    }
    // A video or audio stream plays through the element just rendered.
    this.#streams.update(this.querySelector<HTMLMediaElement>("video, audio"), view);
  }
}

/** Audio's progress drawn over its waveform; decorative, as the audio's own controls report it. */
const waveformProgress = (peaks: readonly number[]) => {
  const bars = (played: boolean) =>
    el(
      "div",
      { class: "calmlens-asset__peaks", "data-played": played },
      getPeakHeights(peaks).map((height) => {
        const bar = el("span");
        bar.style.height = `${height}%`;
        return bar;
      }),
    );
  const progress = el(
    "div",
    {
      class: "calmlens-asset__progress",
      role: "progressbar",
      "aria-hidden": "true",
      "aria-valuemin": 0,
      "aria-valuemax": 100,
      "aria-valuenow": 0,
    },
    [bars(false), bars(true)],
  );
  progress.style.setProperty("--calmlens-played", "0%");
  return progress;
};

/** Defines `<calmlens-uploader>` and `<calmlens-asset>`, if they aren't defined yet. */
export const defineCalmLensElements = (): void => {
  if (typeof customElements === "undefined") return;
  if (!customElements.get("calmlens-uploader")) {
    customElements.define("calmlens-uploader", CalmLensUploaderElement);
  }
  if (!customElements.get("calmlens-asset")) {
    customElements.define("calmlens-asset", CalmLensAssetElement);
  }
};

defineCalmLensElements();

declare global {
  interface HTMLElementTagNameMap {
    "calmlens-uploader": CalmLensUploaderElement;
    "calmlens-asset": CalmLensAssetElement;
  }
  interface HTMLElementEventMap {
    "calmlens-uploaded": CustomEvent<CalmLensUpload>;
    "calmlens-rejected": CustomEvent<UploadItem>;
    "calmlens-failed": CustomEvent<UploadItem>;
    "calmlens-removed": CustomEvent<UploadItem>;
    "calmlens-change": CustomEvent<UploadSnapshot>;
    "calmlens-load": CustomEvent<undefined>;
    "calmlens-error": CustomEvent<undefined>;
    "calmlens-availability-change": CustomEvent<AssetAvailability>;
    "calmlens-age-confirm-request": CustomEvent<undefined>;
    "calmlens-play": CustomEvent<undefined>;
    "calmlens-ended": CustomEvent<undefined>;
    "calmlens-timeupdate": CustomEvent<number>;
  }
}

export * from "./ElementPreviews";
