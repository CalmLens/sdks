// Web components for uploads, assets and comments, for plain HTML, Angular, Solid, Lit and any
// other UI library: `<calmlens-uploader>`, `<calmlens-asset>`, the asset viewers and
// `<calmlens-comments>`. Importing this module defines them all. They render into the page (no
// shadow DOM), so the stylesheet and your own CSS apply.

import type { AssetAvailability, CdnTransform, ViewerClaims } from "./client/CalmLensTypes";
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
import { createUploadController } from "./ui/BrowserUpload";
import { widgetButtons } from "./ui/Button";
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
} from "./ui/ElementUtils";
import { toInputAccept } from "./ui/FileAccept";
import { renderFileIconSvg } from "./ui/FileIcons";
import { createIcon, OUTCOME_ICONS, type WidgetIcons } from "./ui/Icons";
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
import type { UploadController } from "./ui/UploadController";
import { syncUploaderTheme, uploaderThemeKey } from "./ui/UploaderTheme";
import type { PdfAssetOptions, ViewerAsset } from "./ui/viewers";

export * from "./chat/Elements";
export * from "./comments/Elements";
export * from "./composer/Elements";
export * from "./media/Elements";
export * from "./photos/Elements";
export * from "./queue/Elements";
export * from "./report/Elements";
export * from "./reviews/Elements";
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
    "data-cl-part": "upload-thumb",
    "data-cl-kind": "file",
    "aria-hidden": "true",
  });
  thumbnail.innerHTML = svg;
  return thumbnail;
};

interface UploadRow {
  element: HTMLLIElement;
  progress: HTMLProgressElement;
  status: HTMLParagraphElement;
  statusText: HTMLSpanElement;
  statusIcon?: SVGSVGElement;
  outcome?: "accepted" | "restricted" | "rejected";
  chooseAnother: HTMLButtonElement;
  retry: HTMLButtonElement;
  remove: HTMLButtonElement;
}

const UPLOADER_PROPERTIES = [
  "projectId",
  "uploaderId",
  "tokenUrl",
  "accept",
  "maxFileSizeInBytes",
  "maxFileSize",
  "byType",
  "crop",
  "autoUpload",
  "multiple",
  "maxFiles",
  "disabled",
  "capture",
  "camera",
  "baseUrl",
  "cdnBaseUrl",
  "name",
  "token",
  "getToken",
  "upload",
  "checkStatus",
  "checkUpload",
  "createClient",
  "fetch",
  "icons",
  "messages",
  "theme",
  "font",
  "controller",
] as const;

/**
 * `<calmlens-uploader uploader-id="…" token-url="/api/upload-token">` uploads through an
 * uploader and dispatches `calmlens-uploaded` with `{ assetId, status, file }` for each
 * finished upload. Form-associated custom element (`name`, `disabled`, `form.reset()`).
 * Attributes: `uploader-id`, `token-url`, `accept`, `max-file-size-in-bytes`, `crop`, `no-auto-upload`,
 * `multiple`, `max-files`, `disabled`, `capture`, `camera`, `base-url`, `cdn-base-url`, and `name`.
 * Set the `byType`, `token`, `upload`, `checkStatus`, `checkUpload`, `messages`, `theme` (your site's theme)
 * and `controller` properties from script for anything an attribute can't hold.
 */
export class CalmLensUploaderElement extends BaseElement {
  static formAssociated = true;

  static observedAttributes = [
    "project-id",
    "uploader-id",
    "token-url",
    "accept",
    "max-file-size-in-bytes",
    "max-file-size",
    "crop",
    "no-auto-upload",
    "multiple",
    "max-files",
    "disabled",
    "capture",
    "camera",
    "base-url",
    "cdn-base-url",
    "name",
  ];

  #internals = typeof this.attachInternals === "function" ? this.attachInternals() : undefined;
  #formDisabled = false;
  #upgrading = false;
  #byType?: UploadControllerOptions["byType"];
  #crop?: UploadControllerOptions["crop"];
  #token?: UploadControllerOptions["token"];
  #getToken?: UploadControllerOptions["getToken"];
  #upload?: UploadControllerOptions["upload"];
  #checkStatus?: UploadControllerOptions["checkStatus"];
  #checkUpload?: UploadControllerOptions["checkUpload"];
  #createClient?: UploadControllerOptions["createClient"];
  #fetch?: UploadControllerOptions["fetch"];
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

  get form(): HTMLFormElement | null {
    return this.#internals?.form ?? null;
  }

  get name(): string {
    return this.getAttribute("name") ?? "";
  }
  set name(value: string) {
    setStringAttr(this, "name", value || undefined);
  }

  get projectId(): string | undefined {
    return this.getAttribute("project-id") ?? undefined;
  }
  set projectId(value: string | undefined) {
    setStringAttr(this, "project-id", value);
  }

  get uploaderId(): string | undefined {
    return this.getAttribute("uploader-id") ?? undefined;
  }
  set uploaderId(value: string | undefined) {
    setStringAttr(this, "uploader-id", value);
  }

  get tokenUrl(): string | undefined {
    return this.getAttribute("token-url") ?? undefined;
  }
  set tokenUrl(value: string | undefined) {
    setStringAttr(this, "token-url", value);
  }

  get accept(): string | undefined {
    return this.getAttribute("accept") ?? undefined;
  }
  set accept(value: string | undefined) {
    setStringAttr(this, "accept", value);
  }

  get maxFileSizeInBytes(): number | undefined {
    return numberAttribute(this, "max-file-size-in-bytes");
  }
  set maxFileSizeInBytes(value: number | undefined) {
    setNumberAttr(this, "max-file-size-in-bytes", value);
  }

  /** @deprecated Use `maxFileSizeInBytes`, which wins when both are set. */
  get maxFileSize(): number | undefined {
    return numberAttribute(this, "max-file-size");
  }
  set maxFileSize(value: number | undefined) {
    setNumberAttr(this, "max-file-size", value);
  }

  get byType(): UploadControllerOptions["byType"] {
    return this.#byType;
  }
  set byType(value: UploadControllerOptions["byType"]) {
    this.#byType = value;
    this.#updateOptions();
    this.#render();
  }

  /** Whether images can be cropped before they're sent, or how: set `CropOptions` from script. */
  get crop(): UploadControllerOptions["crop"] {
    return this.#crop ?? this.hasAttribute("crop");
  }
  set crop(value: UploadControllerOptions["crop"]) {
    this.#crop = value;
    this.#updateOptions();
  }

  get autoUpload(): boolean {
    return !this.hasAttribute("no-auto-upload");
  }
  set autoUpload(value: boolean) {
    setBooleanAttr(this, "no-auto-upload", !value);
  }

  get multiple(): boolean {
    return this.hasAttribute("multiple");
  }
  set multiple(value: boolean) {
    setBooleanAttr(this, "multiple", value);
  }

  get maxFiles(): number | undefined {
    return numberAttribute(this, "max-files");
  }
  set maxFiles(value: number | undefined) {
    setNumberAttr(this, "max-files", value);
  }

  get disabled(): boolean {
    return this.hasAttribute("disabled") || this.#formDisabled;
  }
  set disabled(value: boolean) {
    setBooleanAttr(this, "disabled", value);
  }

  get capture(): "user" | "environment" | undefined {
    return (this.getAttribute("capture") as "user" | "environment" | null) ?? undefined;
  }
  set capture(value: "user" | "environment" | undefined) {
    setStringAttr(this, "capture", value);
  }

  get camera(): boolean {
    return this.hasAttribute("camera");
  }
  set camera(value: boolean) {
    setBooleanAttr(this, "camera", value);
  }

  get baseUrl(): string | undefined {
    return this.getAttribute("base-url") ?? undefined;
  }
  set baseUrl(value: string | undefined) {
    setStringAttr(this, "base-url", value);
  }

  get cdnBaseUrl(): string | undefined {
    return this.getAttribute("cdn-base-url") ?? undefined;
  }
  set cdnBaseUrl(value: string | undefined) {
    setStringAttr(this, "cdn-base-url", value);
  }

  /** The client token, or a function returning one per file, instead of `token-url`. */
  get token(): UploadControllerOptions["token"] {
    return this.#token;
  }
  set token(value: UploadControllerOptions["token"]) {
    this.#token = value;
    this.#updateOptions();
  }

  /** Returns a fresh client token for each file, taking precedence over `token-url`. */
  get getToken(): UploadControllerOptions["getToken"] {
    return this.#getToken;
  }
  set getToken(value: UploadControllerOptions["getToken"]) {
    this.#getToken = value;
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

  /** Custom `fetch` for uploader requests, replacing the default XHR progress upload. */
  get fetch(): UploadControllerOptions["fetch"] {
    return this.#fetch;
  }
  set fetch(value: UploadControllerOptions["fetch"]) {
    this.#fetch = value;
    this.#updateOptions();
  }

  get messages(): Partial<CalmLensMessages> | undefined {
    return this.#messages;
  }
  set messages(value: Partial<CalmLensMessages> | undefined) {
    this.#messages = value;
    if (!this.#upgrading) this.#render();
  }
  get icons(): WidgetIcons | undefined {
    return this.#icons;
  }
  set icons(value: WidgetIcons | undefined) {
    this.#icons = value;
    if (!this.#upgrading) this.#render();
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
    if (!this.#upgrading) this.#syncTheme();
  }

  /** The theme's font (`null` for your page's), in place of the site's. */
  get font(): SiteThemeFont | undefined {
    return this.#font;
  }
  set font(value: SiteThemeFont | undefined) {
    this.#font = value;
    if (!this.#upgrading) this.#syncTheme();
  }

  /** Applies the theme again when it, or the uploader whose own it reads, changed. */
  #syncTheme() {
    if (!this.isConnected) return;
    const options = { theme: this.#theme, font: this.#font };
    const { projectId, uploaderId, baseUrl, token } = this.controller.options;
    const tokenKey = typeof token === "string" ? token : "";
    const key = `${uploaderThemeKey(options)} ${projectId} ${uploaderId} ${baseUrl} ${tokenKey}`;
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
    if (this.isConnected && !this.#upgrading) {
      this.#subscribe();
      this.#render();
    }
  }

  #syncFormValue() {
    const ids = this.controller
      .getSnapshot()
      .items.filter((item) => item.stage === "complete" && item.assetId)
      .map((item) => item.assetId!);
    syncMultipleFormValue(this.#internals, this.name || "calmlens", ids);
  }

  formDisabledCallback(disabled: boolean): void {
    this.#formDisabled = disabled;
    if (!this.#upgrading) this.#render();
  }

  formResetCallback(): void {
    this.controller.clear();
    this.#syncFormValue();
  }

  #updateOptions() {
    if (!this.#external) this.#controller?.setOptions(this.#options());
  }

  #subscribe() {
    this.#unsubscribe = this.controller.subscribe((snapshot) => {
      this.#renderItems();
      this.#syncFormValue();
      dispatchElementEvent(this, "calmlens-change", snapshot);
    });
  }

  #options(): UploadControllerOptions {
    const emit = <K extends keyof CalmLensElementEvents>(
      type: K,
      detail: CalmLensElementEvents[K],
    ) => dispatchElementEvent(this, type, detail);
    return {
      projectId: this.getAttribute("project-id") ?? undefined,
      uploaderId: this.getAttribute("uploader-id") ?? undefined,
      upload: this.upload,
      checkStatus: this.checkStatus,
      checkUpload: this.checkUpload,
      createClient: this.createClient,
      fetch: this.fetch,
      token: this.token,
      getToken: this.getToken,
      tokenUrl: this.getAttribute("token-url") ?? undefined,
      accept: this.getAttribute("accept") ?? undefined,
      maxFileSizeInBytes: numberAttribute(this, "max-file-size-in-bytes"),
      maxFileSize: numberAttribute(this, "max-file-size"),
      byType: this.#byType,
      crop: this.crop,
      autoUpload: !this.hasAttribute("no-auto-upload"),
      multiple: this.hasAttribute("multiple"),
      maxFiles: numberAttribute(this, "max-files"),
      baseUrl: this.getAttribute("base-url") ?? undefined,
      cdnBaseUrl: this.getAttribute("cdn-base-url") ?? undefined,
      // The site's human check shows below the uploader, in the colour scheme the theme applied.
      element: () => this,
      messages: this.#messages,
      onUploaded: (upload) => emit("calmlens-uploaded", upload),
      onRejected: (item) => emit("calmlens-rejected", item),
      onFailed: (item) => emit("calmlens-failed", item),
      onRemoved: (item) => emit("calmlens-removed", item),
    };
  }

  connectedCallback() {
    this.#upgrading = true;
    try {
      upgradeProperties(this, UPLOADER_PROPERTIES);
    } finally {
      this.#upgrading = false;
    }
    this.setAttribute("data-cl-widget", "uploader");
    this.#subscribe();
    this.#render();
    this.#syncFormValue();
  }

  disconnectedCallback() {
    this.#themeApplied?.remove();
    this.#themeApplied = undefined;
    this.#unsubscribe?.();
    if (!this.#external) this.controller.clear();
  }

  attributeChangedCallback() {
    if (this.#upgrading) return;
    this.#updateOptions();
    if (this.isConnected) {
      this.#render();
      this.#syncFormValue();
    }
  }

  #render() {
    if (!this.isConnected) return;
    this.#updateOptions();
    this.#syncTheme();
    const { multiple } = this.controller.options;
    const accept = toInputAccept(this.controller.options.accept);
    const messages = resolveMessages(this.#messages);
    const disabled = this.disabled;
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
    const button = el("button", { ...widgetButtons.choose, disabled }, [view.chooseLabel]);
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
          "data-cl-camera": "",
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
            ...widgetButtons.camera,
            disabled,
          },
          [createIcon("camera", this.#icons), messages.useCamera],
        )
      : undefined;
    cameraButton?.addEventListener("click", (event) => {
      event.stopPropagation();
      if (!this.disabled) this.#cameraInput?.click();
    });
    const title = el("p", { "data-cl-part": "dropzone-title" }, [messages.dropzoneTitle]);
    const zone = el("div", { "data-cl-part": "dropzone", "data-cl-disabled": disabled }, [
      el("span", { "data-cl-part": "dropzone-icon" }, [createIcon("upload", this.#icons)]),
      el("div", { "data-cl-part": "dropzone-text" }, [
        title,
        view.hint && el("p", { "data-cl-part": "dropzone-hint" }, [view.hint]),
      ]),
      el("div", { "data-cl-part": "dropzone-actions" }, [button, cameraButton]),
    ]);
    const setDragging = (dragging: boolean) => {
      this.#dragging = dragging;
      zone.toggleAttribute("data-cl-dragging", dragging);
      title.textContent = dragging ? messages.dropzoneTitleDragging : messages.dropzoneTitle;
    };
    const onDragOver = (event: DragEvent) => {
      event.preventDefault();
      if (!this.disabled && !this.#dragging) setDragging(true);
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
      if (!this.disabled && event.dataTransfer) {
        this.controller.addFiles(event.dataTransfer.files);
      }
    });
    zone.addEventListener("paste", (event) => {
      const files = event.clipboardData?.files;
      if (!this.disabled && files?.length) this.controller.addFiles(files);
    });
    this.#rows.clear();
    const nodes: HTMLElement[] = [zone, input];
    if (cameraInput) nodes.push(cameraInput);
    nodes.push(el("ul", { "data-cl-part": "uploads", hidden: true }));
    // An image being cropped stays open.
    const cropStep = this.querySelector<HTMLElement>(':scope > [data-cl-part="crop"]');
    if (cropStep) nodes.push(cropStep);
    this.replaceChildren(...nodes);
    this.#renderItems();
  }

  #openPicker() {
    if (!this.disabled) this.#input?.click();
  }

  #createRow(item: UploadItem<File>, view: ReturnType<typeof describeUploadItem>): UploadRow {
    const thumbnail = item.previewUrl
      ? el("span", { "data-cl-part": "upload-thumb" }, [
          el("img", { src: item.previewUrl, alt: "" }),
        ])
      : fileThumbnail(view.fileIcon);
    const progress = el("progress", { "data-cl-part": "upload-progress", max: 100 });
    const statusText = el("span");
    const status = el("p", { "data-cl-part": "upload-message", role: "status" }, [statusText]);
    const chooseAnother = el("button", widgetButtons.chooseAnother);
    chooseAnother.addEventListener("click", () => this.#openPicker());
    const retry = el("button", widgetButtons.retry, [createIcon("retry", this.#icons)]);
    retry.addEventListener("click", () => this.controller.retry(item.key));
    const remove = el("button", widgetButtons.remove, [createIcon("remove", this.#icons)]);
    remove.addEventListener("click", () => {
      const current = this.controller.getSnapshot().items.find((other) => other.key === item.key);
      if (current && isUploadItemBusy(current)) this.controller.cancel(item.key);
      else this.controller.remove(item.key);
    });
    const element = el("li", { "data-cl-part": "upload", "data-cl-key": item.key }, [
      thumbnail,
      el("div", { "data-cl-part": "upload-body" }, [
        el("span", { "data-cl-part": "upload-name" }, [item.file.name]),
        el("span", { "data-cl-part": "upload-size" }, [view.size]),
        progress,
        status,
      ]),
      el("div", { "data-cl-part": "upload-actions" }, [chooseAnother, retry, remove]),
    ]);
    return { element, progress, status, statusText, chooseAnother, retry, remove };
  }

  #renderItems() {
    const list = this.querySelector<HTMLUListElement>(':scope > [data-cl-part="uploads"]');
    const zone = this.querySelector<HTMLElement>(':scope > [data-cl-part="dropzone"]');
    if (!list || !zone) return;

    const messages = resolveMessages(this.#messages);
    const snapshot = this.controller.getSnapshot();
    const view = describeUploader(snapshot, this.controller.options, messages);
    const disabled = this.disabled;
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
      row.element.dataset.clStage = item.stage;
      if (item.humanCheck) row.element.dataset.clHumanCheck = item.humanCheck;
      else delete row.element.dataset.clHumanCheck;
      if (itemView.outcome) row.element.dataset.clOutcome = itemView.outcome;
      else delete row.element.dataset.clOutcome;
      row.progress.hidden = !itemView.busy;
      row.progress.setAttribute("aria-label", itemView.message);
      if (itemView.progressPercent === undefined) row.progress.removeAttribute("value");
      else row.progress.value = itemView.progressPercent;
      row.status.hidden = !itemView.message;
      if (row.outcome !== itemView.outcome) {
        row.statusIcon?.remove();
        row.statusIcon = undefined;
        row.outcome = itemView.outcome;
        if (itemView.outcome) {
          const icon = createIcon(OUTCOME_ICONS[itemView.outcome], this.#icons);
          icon.setAttribute("data-cl-part", "status-icon");
          icon.setAttribute("width", "14");
          icon.setAttribute("height", "14");
          row.status.prepend(icon);
          row.statusIcon = icon;
        }
      }
      if (row.statusText.textContent !== itemView.message) {
        row.statusText.textContent = itemView.message;
      }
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

  #upgrading = false;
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
      upgradeProperties(this, [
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
        "messages",
        "info",
        "onExpired",
        "pdf",
        "getText",
        "renderUnavailable",
        "renderAgeGate",
      ]);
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
    this.toggleAttribute("data-cl-sized", Boolean(ratio));
    const averageColor = state.info?.content?.preview?.averageColor;
    if (averageColor) this.style.setProperty("--calmlens-average-color", averageColor);
    else this.style.removeProperty("--calmlens-average-color");
    this.style.setProperty("--calmlens-fit", this.getAttribute("fit"));
    this.dataset.clKind = view.kind;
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
    const messages = resolveMessages(this.#messages);
    const loadKey = getAssetViewKey(view);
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
      }
      const media = this.querySelector<HTMLMediaElement>(
        'video[data-cl-part="asset-content"], audio[data-cl-part="asset-content"]',
      );
      if (media && (view.kind === "video" || view.kind === "audio")) {
        media.controls = options.video.controls ?? true;
        media.autoplay = Boolean(options.video.autoPlay);
        media.muted = Boolean(options.video.muted);
        media.loop = Boolean(options.video.loop);
        setAttr(media, "aria-label", alt || undefined);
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
    const placeholder = placeholderUrl
      ? el("img", {
          "data-cl-part": "asset-placeholder",
          src: placeholderUrl,
          alt: "",
          "aria-hidden": "true",
        })
      : undefined;
    const notice = (children: Child[]) => el("div", { "data-cl-part": "asset-notice" }, children);
    const playable = (media: HTMLMediaElement) => {
      media.addEventListener("loadedmetadata", () => {
        this.#session.mediaLoaded(media);
        this.dataset.clState = "loaded";
        this.#emit("calmlens-load");
      });
      media.addEventListener("error", () => {
        if (this.#streams.recover(media)) return;
        this.#session.mediaFailed(
          {
            position: media.currentTime || 0,
            playing: !media.paused && !media.ended,
          },
          new Error(media.error?.message || "Failed to load media"),
        );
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
        "data-cl-part": "asset-content",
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
      content.addEventListener("error", () =>
        this.#session.failed(new Error("Failed to load image")),
      );
      return content;
    };
    const present = (...nodes: (Node | undefined)[]) =>
      this.replaceChildren(...nodes.filter((node): node is Node => node !== undefined));

    if (view.kind === "unavailable") {
      this.dataset.clState = "error";
      this.#emit("calmlens-error", state.error ?? new Error("Asset is not available"));
      present(
        this.#renderUnavailable?.() ??
          notice([
            el("p", {}, [
              createIcon("unavailable", this.#icons),
              el("span", { "data-cl-part": "asset-label" }, [messages.unavailable]),
            ]),
          ]),
      );
    } else if (view.kind === "age-restricted") {
      const confirm = () => this.#emit("calmlens-age-confirm-request");
      if (this.#renderAgeGate) {
        present(placeholder, this.#renderAgeGate({ placeholderUrl, confirm }));
      } else {
        const reveal = el("button", widgetButtons.reveal, [messages.reveal]);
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
        ? el("div", { "data-cl-part": "asset-bar" }, [
            el(
              "a",
              {
                ...widgetButtons.website,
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
            "data-cl-part": "asset-scroll",
            role: "region",
            "aria-label":
              alt ||
              (view.link
                ? new URL(view.link).host
                : state.info?.name ||
                  messages.openWebsite.replace(/\{host\}/g, "").trim() ||
                  undefined),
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
              "data-cl-part": "asset-content",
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
        el(
          "audio",
          {
            "data-cl-part": "asset-content",
            src: view.stream ? undefined : view.src,
            controls: options.video.controls,
            autoplay: options.video.autoPlay,
            muted: options.video.muted,
            loop: options.video.loop,
            preload: "metadata",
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
      );
      const progress = view.peaks && waveformProgress(view.peaks);
      if (progress) {
        audio.addEventListener("timeupdate", () => {
          const played = getPlayedPercent(audio);
          progress.style.setProperty("--calmlens-played", `${played}%`);
        });
      }
      const waveform =
        view.waveformUrl || progress
          ? el("div", { "data-cl-part": "asset-waveform" }, [
              view.waveformUrl &&
                el("img", {
                  "data-cl-part": "asset-wave",
                  src: view.waveformUrl,
                  alt: "",
                  "aria-hidden": "true",
                }),
              progress,
            ])
          : undefined;
      waveform?.addEventListener("click", (event) => {
        if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
        const rect = waveform.getBoundingClientRect();
        if (rect.width <= 0) return;
        const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
        audio.currentTime = ratio * audio.duration;
      });
      present(waveform, audio);
    } else if (isMountedViewerKind(view.kind)) {
      const root = el("div", { "data-cl-part": "asset-viewer" });
      present(root);
      this.#viewers.update(root, view.kind, viewerOptions, (viewerState, error) => {
        if (viewerState === "loading") return;
        if (viewerState === "loaded") this.#session.loaded();
        this.dataset.clState = viewerState;
        this.#emit(
          viewerState === "loaded" ? "calmlens-load" : "calmlens-error",
          viewerState === "error" ? (error ?? new Error("Viewer failed to load")) : undefined,
        );
      });
    } else if (view.kind === "file") {
      const file = el("span", {
        "data-cl-part": "asset-file",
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
      { "data-cl-part": "asset-peaks", "data-cl-played": played },
      getPeakHeights(peaks).map((height) => {
        const bar = el("span");
        bar.style.height = `${height}%`;
        return bar;
      }),
    );
  const progress = el(
    "div",
    {
      "data-cl-part": "asset-progress",
      "aria-hidden": "true",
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
    "calmlens-error": CustomEvent<Error>;
    "calmlens-availability-change": CustomEvent<AssetAvailability>;
    "calmlens-age-confirm-request": CustomEvent<undefined>;
    "calmlens-play": CustomEvent<undefined>;
    "calmlens-ended": CustomEvent<undefined>;
    "calmlens-timeupdate": CustomEvent<number>;
  }
  namespace JSX {
    interface IntrinsicElements {
      "calmlens-uploader": CustomElementAttributes<{
        name?: string;
        "project-id"?: string;
        projectId?: string;
        "uploader-id"?: string;
        uploaderId?: string;
        "token-url"?: string;
        tokenUrl?: string;
        accept?: string;
        "max-file-size-in-bytes"?: number | string;
        maxFileSizeInBytes?: number;
        /** @deprecated Use `max-file-size-in-bytes`. */
        "max-file-size"?: number | string;
        /** @deprecated Use `maxFileSizeInBytes`. */
        maxFileSize?: number;
        byType?: UploadControllerOptions["byType"];
        crop?: UploadControllerOptions["crop"] | string;
        "no-auto-upload"?: boolean | string;
        autoUpload?: boolean;
        multiple?: boolean | string;
        "max-files"?: number | string;
        maxFiles?: number;
        disabled?: boolean | string;
        capture?: "user" | "environment";
        camera?: boolean | string;
        "base-url"?: string;
        baseUrl?: string;
        "cdn-base-url"?: string;
        cdnBaseUrl?: string;
      }>;
      "calmlens-asset": CustomElementAttributes<{
        src?: string;
        display?: AssetDisplay;
        "viewer-claims"?: string;
        viewerClaims?: ViewerClaims;
        alt?: string;
        fit?: "contain" | "cover";
        "aspect-ratio"?: number | string;
        aspectRatio?: number;
        eager?: boolean | string;
        "fetch-priority"?: "high" | "low" | "auto";
        fetchPriority?: "high" | "low" | "auto";
        lens?: string;
        transform?: string | CdnTransform;
        widths?: string | number[];
        sizes?: string;
        "no-controls"?: boolean | string;
        controls?: boolean;
        autoplay?: boolean | string;
        autoPlay?: boolean;
        muted?: boolean | string;
        loop?: boolean | string;
        "no-stream"?: boolean | string;
        stream?: boolean;
        "initial-page"?: number | string;
        initialPage?: number;
        "page-size"?: number | string;
        pageSize?: number;
      }>;
    }
  }
}

export * from "./ElementPreviews";
