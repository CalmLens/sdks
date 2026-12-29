// `<calmlens-uploader>`: the upload widget as a web component.

import { renderUploaderPreview } from "../ElementPreviews";
import { type AttachableWidget, createElementWidget, type ElementOptions } from "../ui/Attach";
import type { UploadControllerOptions, UploadItem } from "../ui/BrowserUpload";
import { createUploadController } from "../ui/BrowserUpload";
import { widgetButtons } from "../ui/Button";
import { clearClassNames, syncClassNames, type WidgetClassNames } from "../ui/ClassNames";
import { el, pageDraw } from "../ui/Dom";
import type { CalmLensElementEvents } from "../ui/ElementEvents";
import {
  BaseElement,
  dispatchElementEvent,
  numberAttribute,
  setBooleanAttr,
  setNumberAttr,
  setStringAttr,
  syncMultipleFormValue,
  upgradeProperties,
} from "../ui/ElementUtils";
import { renderWidgetCrashFallback } from "../ui/ErrorFallback";
import { toInputAccept } from "../ui/FileAccept";
import { createFileIconSvg, getFileIcon } from "../ui/FileIcons";
import { createIcon, OUTCOME_ICONS, type WidgetIcons } from "../ui/Icons";
import {
  clearLocaleAttributes,
  type LocaleInput,
  resolveLocaleMessages,
  syncLocaleAttributes,
} from "../ui/Locale";
import {
  type CalmLensMessages,
  describeUploader,
  describeUploadItem,
  isUploadItemBusy,
  resolveMessages,
} from "../ui/Messages";
import { serverRoot } from "../ui/ServerTheme";
import type { SiteTheme, SiteThemeFont } from "../ui/SiteTheme";
import type { UploadController } from "../ui/UploadController";
import { drawUploader } from "../ui/UploaderContent";
import { syncUploaderTheme, uploaderThemeKey } from "../ui/UploaderTheme";

/** A row's file-type icon, built with DOM nodes (Trusted-Types-safe, no `innerHTML`). */
const fileThumbnail = (file: File, icons?: WidgetIcons) =>
  el("span", { "data-cl-part": "upload-thumb", "data-cl-kind": "file", "aria-hidden": "true" }, [
    createFileIconSvg(getFileIcon(file), 40, icons),
  ]);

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

export const UPLOADER_PROPERTIES = [
  "projectId",
  "uploaderId",
  "tokenUrl",
  "accept",
  "maxFileSizeInBytes",
  "maxFileSize",
  "byType",
  "crop",
  "resize",
  "resumable",
  "autoUpload",
  "multiple",
  "maxFiles",
  "concurrency",
  "decisionTimeoutMs",
  "disabled",
  "required",
  "capture",
  "camera",
  "modal",
  "triggerLabel",
  "baseUrl",
  "cdnBaseUrl",
  "name",
  "token",
  "getToken",
  "upload",
  "checkStatus",
  "checkUpload",
  "humanCheck",
  "createClient",
  "fetch",
  "icons",
  "classNames",
  "locale",
  "messages",
  "theme",
  "font",
  "controller",
] as const;

/**
 * `<calmlens-uploader uploader-id="…" token-url="/api/upload-token">` uploads through an
 * uploader and dispatches `calmlens-uploaded` with `{ assetId, status, file }` for each
 * finished upload. Form-associated custom element (`name`, `disabled`, `form.reset()`).
 * Attributes: `uploader-id`, `token-url`, `token`, `accept`, `max-file-size-in-bytes`, `crop`, `no-auto-upload`,
 * `multiple`, `max-files`, `concurrency`, `decision-timeout-ms`, `disabled`, `capture`, `camera`, `base-url`, `cdn-base-url`, and `name`.
 * Set the `byType`, `token`, `upload`, `checkStatus`, `checkUpload`, `humanCheck`, `messages`, `theme` (your site's theme)
 * and `controller` properties from script for anything an attribute can't hold.
 */
export class CalmLensUploaderElement extends BaseElement {
  static formAssociated = true;

  static observedAttributes = [
    "project-id",
    "uploader-id",
    "token-url",
    "token",
    "accept",
    "max-file-size-in-bytes",
    "max-file-size",
    "crop",
    "no-auto-upload",
    "multiple",
    "max-files",
    "concurrency",
    "decision-timeout-ms",
    "disabled",
    "required",
    "capture",
    "camera",
    "modal",
    "trigger-label",
    "base-url",
    "cdn-base-url",
    "name",
    "locale",
  ];

  #internals = typeof this.attachInternals === "function" ? this.attachInternals() : undefined;
  #formDisabled = false;
  #upgrading = false;
  #byType?: UploadControllerOptions["byType"];
  #crop?: UploadControllerOptions["crop"];
  #resize?: UploadControllerOptions["resize"];
  #resumable?: UploadControllerOptions["resumable"];
  #token?: UploadControllerOptions["token"];
  #getToken?: UploadControllerOptions["getToken"];
  #upload?: UploadControllerOptions["upload"];
  #checkStatus?: UploadControllerOptions["checkStatus"];
  #checkUpload?: UploadControllerOptions["checkUpload"];
  #humanCheck?: UploadControllerOptions["humanCheck"];
  #createClient?: UploadControllerOptions["createClient"];
  #fetch?: UploadControllerOptions["fetch"];
  #icons?: WidgetIcons;
  #classNames?: WidgetClassNames;
  #locale?: LocaleInput;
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

  /** Optional client-side image resize settings run before validation and upload. */
  get resize(): UploadControllerOptions["resize"] {
    return this.#resize;
  }
  set resize(value: UploadControllerOptions["resize"]) {
    this.#resize = value;
    this.#updateOptions();
  }

  /** Cross-reload resumable multipart upload configuration. Defaults to `true`. */
  get resumable(): UploadControllerOptions["resumable"] {
    return this.#resumable;
  }
  set resumable(value: UploadControllerOptions["resumable"]) {
    this.#resumable = value;
    this.#updateOptions();
  }

  get modal(): boolean {
    return this.hasAttribute("modal");
  }
  set modal(value: boolean) {
    setBooleanAttr(this, "modal", value);
  }

  get triggerLabel(): string | undefined {
    return this.getAttribute("trigger-label") ?? undefined;
  }
  set triggerLabel(value: string | undefined) {
    setStringAttr(this, "trigger-label", value);
  }

  /** Opens the uploader dialog when `modal` mode is enabled. */
  openModal(): void {
    const dialog = this.querySelector<HTMLDialogElement>(':scope > [data-cl-part="modal-dialog"]');
    if (!dialog || dialog.open) return;
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
  }

  /** Closes the uploader dialog when `modal` mode is enabled. */
  closeModal(): void {
    const dialog = this.querySelector<HTMLDialogElement>(':scope > [data-cl-part="modal-dialog"]');
    if (!dialog?.open) return;
    if (typeof dialog.close === "function") dialog.close();
    else dialog.removeAttribute("open");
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

  /** How many files upload at once; defaults to 3. */
  get concurrency(): number | undefined {
    return numberAttribute(this, "concurrency");
  }
  set concurrency(value: number | undefined) {
    setNumberAttr(this, "concurrency", value);
  }

  /** How long to wait for each file's decision, in milliseconds; defaults to 15000. */
  get decisionTimeoutMs(): number | undefined {
    return numberAttribute(this, "decision-timeout-ms");
  }
  set decisionTimeoutMs(value: number | undefined) {
    setNumberAttr(this, "decision-timeout-ms", value);
  }

  get disabled(): boolean {
    return this.hasAttribute("disabled") || this.#formDisabled;
  }
  set disabled(value: boolean) {
    setBooleanAttr(this, "disabled", value);
  }

  get required(): boolean {
    return this.hasAttribute("required");
  }
  set required(value: boolean) {
    setBooleanAttr(this, "required", value);
  }

  get validity(): ValidityState | undefined {
    return this.#internals?.validity;
  }
  get validationMessage(): string {
    return this.#internals?.validationMessage ?? "";
  }
  get willValidate(): boolean {
    return this.#internals?.willValidate ?? false;
  }
  checkValidity(): boolean {
    return this.#internals?.checkValidity ? this.#internals.checkValidity() : true;
  }
  reportValidity(): boolean {
    return this.#internals?.reportValidity ? this.#internals.reportValidity() : true;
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
    return this.#token ?? this.getAttribute("token") ?? undefined;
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

  /** Runs the human check when the uploader's site asks for one, in place of CalmLens's own. */
  get humanCheck(): UploadControllerOptions["humanCheck"] {
    return this.#humanCheck;
  }
  set humanCheck(value: UploadControllerOptions["humanCheck"]) {
    this.#humanCheck = value;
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
      this.#render();
    }
  }
  #resolvedMessages(): CalmLensMessages {
    return resolveMessages(resolveLocaleMessages("uploader", this.locale, this.#messages));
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
    if (this.#internals?.setValidity) {
      if (this.required && !this.disabled && ids.length === 0) {
        const anchor =
          this.querySelector<HTMLElement>('[data-cl-part="dropzone"] button') ??
          this.#input ??
          undefined;
        this.#internals.setValidity(
          { valueMissing: true },
          this.#resolvedMessages().chooseFile,
          anchor,
        );
      } else {
        this.#internals.setValidity({});
      }
    }
  }

  formDisabledCallback(disabled: boolean): void {
    this.#formDisabled = disabled;
    if (!this.#upgrading) {
      this.#render();
      this.#syncFormValue();
    }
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
      humanCheck: this.humanCheck,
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
      resize: this.#resize,
      resumable: this.#resumable,
      autoUpload: !this.hasAttribute("no-auto-upload"),
      multiple: this.hasAttribute("multiple"),
      maxFiles: numberAttribute(this, "max-files"),
      concurrency: this.concurrency,
      decisionTimeoutMs: this.decisionTimeoutMs,
      baseUrl: this.getAttribute("base-url") ?? undefined,
      cdnBaseUrl: this.getAttribute("cdn-base-url") ?? undefined,
      // The site's human check shows below the uploader, in the colour scheme the theme applied.
      element: () => this,
      messages: resolveLocaleMessages("uploader", this.locale, this.#messages),
      icons: this.#icons,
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
    clearClassNames(this);
    clearLocaleAttributes(this);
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
    try {
      this.#renderBody();
    } catch (error) {
      renderWidgetCrashFallback(this, error);
    }
  }

  #renderBody() {
    this.#updateOptions();
    this.#syncTheme();
    const { multiple } = this.controller.options;
    const accept = toInputAccept(this.controller.options.accept);
    const messages = this.#resolvedMessages();
    const disabled = this.disabled;
    const view = describeUploader(this.controller.getSnapshot(), this.controller.options, messages);
    const nodes = drawUploader(pageDraw, {
      view,
      messages,
      icons: this.#icons,
      accept,
      multiple,
      capture: this.getAttribute("capture") ?? undefined,
      camera: this.hasAttribute("camera"),
      disabled,
    });
    const [zone, input, cameraInput] = nodes as [HTMLElement, HTMLInputElement, HTMLInputElement?];
    const [button, cameraButton] = zone.querySelectorAll("button");
    const title = zone.querySelector('[data-cl-part="dropzone-title"]') as HTMLElement;
    this.#input = input;
    input.addEventListener("change", () => {
      if (input.files) this.controller.addFiles(input.files);
      input.value = "";
    });
    button?.addEventListener("click", (event) => {
      event.stopPropagation();
      this.#openPicker();
    });
    if (cameraButton && cameraInput) {
      cameraInput.addEventListener("change", () => {
        if (cameraInput.files) this.controller.addFiles(cameraInput.files);
        cameraInput.value = "";
      });
      cameraButton.addEventListener("click", (event) => {
        event.stopPropagation();
        if (!this.disabled) cameraInput.click();
      });
    }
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
    // An image being cropped stays open.
    const surface =
      this.querySelector<HTMLElement>(':scope > [data-cl-part="modal-dialog"]') ?? this;
    const cropStep = surface.querySelector<HTMLElement>(':scope > [data-cl-part="crop"]');
    if (cropStep) nodes.push(cropStep);
    if (this.modal) {
      const existingDialog = this.querySelector<HTMLDialogElement>(
        ':scope > [data-cl-part="modal-dialog"]',
      );
      const wasOpen = Boolean(existingDialog?.open);
      const trigger = el(
        "button",
        {
          type: "button",
          "data-cl-part": "modal-trigger",
          "data-cl-button": "primary",
          disabled,
        },
        [this.triggerLabel ?? view.chooseLabel],
      );
      const closeBtn = el(
        "button",
        {
          type: "button",
          "data-cl-part": "modal-close",
          "data-cl-button": "icon",
          "aria-label": messages.cropCancel,
        },
        [createIcon("remove", this.#icons)],
      );
      const header = el("div", { "data-cl-part": "modal-header" }, [
        el("h2", { "data-cl-part": "modal-title" }, [this.triggerLabel ?? view.chooseLabel]),
        closeBtn,
      ]);
      const dialog = el(
        "dialog",
        {
          "data-cl-part": "modal-dialog",
          "aria-label": this.triggerLabel ?? view.chooseLabel,
        },
        [header, ...nodes],
      ) as HTMLDialogElement;
      trigger.addEventListener("click", () => this.openModal());
      closeBtn.addEventListener("click", () => this.closeModal());
      dialog.addEventListener("click", (event) => {
        if (event.target === dialog) this.closeModal();
      });
      this.replaceChildren(trigger, dialog);
      if (wasOpen && typeof dialog.showModal === "function") dialog.showModal();
    } else {
      this.replaceChildren(...nodes);
    }
    this.#renderItems();
    syncLocaleAttributes(this, this.locale);
    syncClassNames(this, this.#classNames);
  }

  #openPicker() {
    if (!this.disabled) this.#input?.click();
  }

  #createRow(item: UploadItem<File>, view: ReturnType<typeof describeUploadItem>): UploadRow {
    const thumbnail = item.previewUrl
      ? el("span", { "data-cl-part": "upload-thumb" }, [
          el("img", { src: item.previewUrl, alt: "" }),
        ])
      : fileThumbnail(item.file, this.#icons);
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
    const surface =
      this.querySelector<HTMLElement>(':scope > [data-cl-part="modal-dialog"]') ?? this;
    const list = surface.querySelector<HTMLUListElement>(':scope > [data-cl-part="uploads"]');
    const zone = surface.querySelector<HTMLElement>(':scope > [data-cl-part="dropzone"]');
    if (!list || !zone) return;

    const messages = this.#resolvedMessages();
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
    syncClassNames(this, this.#classNames);
  }
}

/** The upload widget, for `attach`. */
export const uploaderWidget: AttachableWidget<
  ElementOptions<CalmLensUploaderElement, (typeof UPLOADER_PROPERTIES)[number]>,
  CalmLensUploaderElement
> = /* @__PURE__ */ createElementWidget({
  name: "uploader",
  element: CalmLensUploaderElement,
  optionNames: UPLOADER_PROPERTIES,
  preview: (options) => renderUploaderPreview(options),
  root: (options) => serverRoot("uploader", options),
});
