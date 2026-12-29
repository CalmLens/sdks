// `<calmlens-composer>`: the text and media composer widget as a custom element.

import { type AttachableWidget, createElementWidget, type ElementOptions } from "../ui/Attach";
import type { WidgetClassNames } from "../ui/ClassNames";
import type { ComposerMessages } from "../ui/composer/Messages";
import { renderComposerPreview } from "../ui/composer/Preview";
import {
  type ComposerBundleStart,
  type ComposerOptions,
  type ComposerSubmission,
  type ComposerSubmittedResult,
  type ComposerWidget,
  createComposer,
} from "../ui/composer/Widget";
import {
  BaseElement,
  dispatchElementEvent,
  numberAttribute,
  setBooleanAttr,
  setNumberAttr,
  setStringAttr,
  upgradeProperties,
} from "../ui/ElementUtils";
import type { WidgetIcons } from "../ui/Icons";
import type { LocaleInput } from "../ui/Locale";
import { serverRoot } from "../ui/ServerTheme";
import type { SiteTheme, SiteThemeFont } from "../ui/SiteTheme";
import type { UploadControllerOptions } from "../ui/UploadController";

const COMPOSER_PROPERTIES = [
  "value",
  "defaultValue",
  "label",
  "placeholder",
  "rows",
  "maxLength",
  "submitOnEnter",
  "accept",
  "multiple",
  "maxFiles",
  "maxFileSizeInBytes",
  "maxFileSize",
  "allowEmpty",
  "clearOnSubmit",
  "disabled",
  "required",
  "submitLabel",
  "cancelLabel",
  "attachments",
  "projectId",
  "uploaderId",
  "token",
  "getToken",
  "tokenUrl",
  "baseUrl",
  "cdnBaseUrl",
  "cancelable",
  "name",
  "humanCheck",
  "createUploadClient",
  "upload",
  "startAttachments",
  "theme",
  "font",
  "messages",
  "icons",
  "classNames",
  "locale",
  "onSubmit",
] as const;

export interface CalmLensComposerEvents {
  "calmlens-submitted": ComposerSubmittedResult;
  "calmlens-text-change": string;
  "calmlens-attachments-change": readonly File[];
  "calmlens-cancel": undefined;
  "calmlens-composer-error": unknown;
}

/**
 * `<calmlens-composer>` mounts the CalmLens composer widget. Supports `onSubmit`, direct uploads
 * via `uploader-id` and `token`/`token-url`, and bundle uploads via `startAttachments`.
 * Form-associated custom element (`name`, `disabled`, `form.reset()`).
 * Dispatches `calmlens-submitted`, `calmlens-text-change`, `calmlens-attachments-change`,
 * `calmlens-cancel`, and `calmlens-composer-error`.
 */
export class CalmLensComposerElement extends BaseElement {
  static formAssociated = true;

  static observedAttributes = [
    "value",
    "default-value",
    "label",
    "placeholder",
    "rows",
    "max-length",
    "submit-on-enter",
    "accept",
    "multiple",
    "max-files",
    "max-file-size-in-bytes",
    "max-file-size",
    "allow-empty",
    "no-clear-on-submit",
    "disabled",
    "required",
    "submit-label",
    "cancel-label",
    "no-attachments",
    "project-id",
    "uploader-id",
    "token",
    "token-url",
    "base-url",
    "cdn-base-url",
    "cancelable",
    "name",
    "locale",
  ];

  #internals = typeof this.attachInternals === "function" ? this.attachInternals() : undefined;
  #formDisabled = false;
  #upgrading = false;
  #widget?: ComposerWidget;
  #tokenProp?: UploadControllerOptions<File>["token"];
  #getToken?: UploadControllerOptions<File>["getToken"];
  #humanCheck?: UploadControllerOptions<File>["humanCheck"];
  #createUploadClient?: UploadControllerOptions<File>["createClient"];
  #upload?: UploadControllerOptions<File>["upload"];
  #startAttachments?: () => Promise<ComposerBundleStart>;
  #theme?: SiteTheme | null;
  #font?: SiteThemeFont;
  #messages?: Partial<ComposerMessages>;
  #icons?: WidgetIcons;
  #classNames?: WidgetClassNames;
  #locale?: LocaleInput;
  #onSubmit?: (submission: ComposerSubmission) => void | Promise<void>;

  get form(): HTMLFormElement | null {
    return this.#internals?.form ?? null;
  }

  get name(): string {
    return this.getAttribute("name") ?? "";
  }
  set name(value: string) {
    setStringAttr(this, "name", value || undefined);
  }

  get value(): string {
    return this.#widget?.value ?? this.getAttribute("value") ?? "";
  }
  set value(value: string) {
    if (this.getAttribute("value") !== value) this.setAttribute("value", value);
    else if (!this.#upgrading) this.#render();
  }

  get defaultValue(): string | undefined {
    return this.getAttribute("default-value") ?? undefined;
  }
  set defaultValue(value: string | undefined) {
    setStringAttr(this, "default-value", value);
  }

  get label(): string | undefined {
    return this.getAttribute("label") ?? undefined;
  }
  set label(value: string | undefined) {
    setStringAttr(this, "label", value);
  }

  get placeholder(): string | undefined {
    return this.getAttribute("placeholder") ?? undefined;
  }
  set placeholder(value: string | undefined) {
    setStringAttr(this, "placeholder", value);
  }

  get rows(): number | undefined {
    return numberAttribute(this, "rows");
  }
  set rows(value: number | undefined) {
    setNumberAttr(this, "rows", value);
  }

  get maxLength(): number | undefined {
    return numberAttribute(this, "max-length");
  }
  set maxLength(value: number | undefined) {
    setNumberAttr(this, "max-length", value);
  }

  get submitOnEnter(): boolean {
    return this.hasAttribute("submit-on-enter");
  }
  set submitOnEnter(value: boolean) {
    this.toggleAttribute("submit-on-enter", Boolean(value));
  }

  get accept(): string | undefined {
    return this.getAttribute("accept") ?? undefined;
  }
  set accept(value: string | undefined) {
    setStringAttr(this, "accept", value);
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

  get allowEmpty(): boolean {
    return this.hasAttribute("allow-empty");
  }
  set allowEmpty(value: boolean) {
    setBooleanAttr(this, "allow-empty", value);
  }

  get clearOnSubmit(): boolean {
    return !this.hasAttribute("no-clear-on-submit");
  }
  set clearOnSubmit(value: boolean) {
    setBooleanAttr(this, "no-clear-on-submit", !value);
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

  get submitLabel(): string | undefined {
    return this.getAttribute("submit-label") ?? undefined;
  }
  set submitLabel(value: string | undefined) {
    setStringAttr(this, "submit-label", value);
  }

  get cancelLabel(): string | undefined {
    return this.getAttribute("cancel-label") ?? undefined;
  }
  set cancelLabel(value: string | undefined) {
    setStringAttr(this, "cancel-label", value);
  }

  get attachments(): boolean {
    return !this.hasAttribute("no-attachments");
  }
  set attachments(value: boolean) {
    setBooleanAttr(this, "no-attachments", !value);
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

  get cancelable(): boolean {
    return this.hasAttribute("cancelable");
  }
  set cancelable(value: boolean) {
    setBooleanAttr(this, "cancelable", value);
  }

  get files(): readonly File[] {
    return this.#widget?.files ?? [];
  }

  get token(): UploadControllerOptions<File>["token"] {
    return this.#tokenProp ?? this.getAttribute("token") ?? undefined;
  }
  set token(value: UploadControllerOptions<File>["token"]) {
    this.#tokenProp = value;
    if (!this.#upgrading) this.#render();
  }

  get getToken(): UploadControllerOptions<File>["getToken"] {
    return this.#getToken;
  }
  set getToken(value: UploadControllerOptions<File>["getToken"]) {
    this.#getToken = value;
    if (!this.#upgrading) this.#render();
  }

  get humanCheck(): UploadControllerOptions<File>["humanCheck"] {
    return this.#humanCheck;
  }
  set humanCheck(value: UploadControllerOptions<File>["humanCheck"]) {
    this.#humanCheck = value;
    if (!this.#upgrading) this.#render();
  }

  get createUploadClient(): UploadControllerOptions<File>["createClient"] {
    return this.#createUploadClient;
  }
  set createUploadClient(value: UploadControllerOptions<File>["createClient"]) {
    this.#createUploadClient = value;
    if (!this.#upgrading) this.#render();
  }

  get upload(): UploadControllerOptions<File>["upload"] {
    return this.#upload;
  }
  set upload(value: UploadControllerOptions<File>["upload"]) {
    this.#upload = value;
    if (!this.#upgrading) this.#render();
  }

  get startAttachments(): (() => Promise<ComposerBundleStart>) | undefined {
    return this.#startAttachments;
  }
  set startAttachments(value: (() => Promise<ComposerBundleStart>) | undefined) {
    this.#startAttachments = value;
    if (!this.#upgrading) this.#render();
  }

  get theme(): SiteTheme | null | undefined {
    return this.#theme;
  }
  set theme(value: SiteTheme | null | undefined) {
    this.#theme = value;
    if (!this.#upgrading) this.#render();
  }

  get font(): SiteThemeFont | undefined {
    return this.#font;
  }
  set font(value: SiteThemeFont | undefined) {
    this.#font = value;
    if (!this.#upgrading) this.#render();
  }

  get messages(): Partial<ComposerMessages> | undefined {
    return this.#messages;
  }
  set messages(value: Partial<ComposerMessages> | undefined) {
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
    if (!this.#upgrading) this.#render();
  }

  get locale(): LocaleInput | undefined {
    return this.#locale ?? (this.getAttribute("locale") || undefined);
  }
  set locale(value: LocaleInput | undefined) {
    this.#locale = value;
    if (typeof value === "string") setStringAttr(this, "locale", value);
    else if (value === undefined) this.removeAttribute("locale");
    if (!this.#upgrading) this.#render();
  }

  get onSubmit(): ((submission: ComposerSubmission) => void | Promise<void>) | undefined {
    return this.#onSubmit;
  }
  set onSubmit(value: ((submission: ComposerSubmission) => void | Promise<void>) | undefined) {
    this.#onSubmit = value;
    if (!this.#upgrading) this.#render();
  }

  clear(): void {
    this.#widget?.clear();
    this.#syncFormValue("");
  }

  focus(): void {
    this.#widget?.focus();
  }

  formDisabledCallback(disabled: boolean): void {
    this.#formDisabled = disabled;
    if (!this.#upgrading) {
      this.#render();
      this.#syncFormValue(this.value);
    }
  }

  formResetCallback(): void {
    this.clear();
    const initial = this.getAttribute("default-value") ?? "";
    if (initial) {
      this.setAttribute("value", initial);
      this.#render();
    } else if (this.hasAttribute("value")) {
      this.removeAttribute("value");
    }
    this.#syncFormValue(this.value);
  }

  formStateRestoreCallback(state: string | File | FormData | null): void {
    if (typeof state === "string") {
      this.value = state;
      this.#syncFormValue(state);
    }
  }

  connectedCallback() {
    this.#upgrading = true;
    try {
      upgradeProperties(this, COMPOSER_PROPERTIES);
    } finally {
      this.#upgrading = false;
    }
    this.#render();
  }

  attributeChangedCallback() {
    if (!this.#upgrading) this.#render();
  }

  disconnectedCallback() {
    this.#widget?.destroy();
    this.#widget = undefined;
  }

  #syncFormValue(value: string) {
    this.#internals?.setFormValue?.(value ? value : null);
    if (this.#internals?.setValidity) {
      const empty = !value.trim() && this.files.length === 0;
      if (this.required && !this.disabled && empty) {
        const anchor = this.querySelector<HTMLElement>("textarea") ?? undefined;
        this.#internals.setValidity(
          { valueMissing: true },
          this.placeholder || "Please fill out this field.",
          anchor,
        );
      } else {
        this.#internals.setValidity({});
      }
    }
  }

  #emit<K extends keyof CalmLensComposerEvents>(type: K, detail: CalmLensComposerEvents[K]) {
    dispatchElementEvent(this, type, detail);
  }

  #render() {
    if (!this.isConnected) return;
    const attribute = (name: string) => this.getAttribute(name) ?? undefined;
    const options: ComposerOptions = {
      value: attribute("value"),
      defaultValue: attribute("default-value"),
      label: attribute("label"),
      placeholder: attribute("placeholder"),
      rows: numberAttribute(this, "rows"),
      maxLength: numberAttribute(this, "max-length"),
      submitOnEnter: this.hasAttribute("submit-on-enter"),
      accept: attribute("accept"),
      multiple: this.hasAttribute("multiple"),
      maxFiles: numberAttribute(this, "max-files"),
      maxFileSizeInBytes: numberAttribute(this, "max-file-size-in-bytes"),
      maxFileSize: numberAttribute(this, "max-file-size"),
      allowEmpty: this.hasAttribute("allow-empty"),
      clearOnSubmit: !this.hasAttribute("no-clear-on-submit"),
      disabled: this.disabled,
      submitLabel: attribute("submit-label"),
      cancelLabel: attribute("cancel-label"),
      attachments: !this.hasAttribute("no-attachments"),
      projectId: attribute("project-id"),
      uploaderId: attribute("uploader-id"),
      token: this.#tokenProp ?? attribute("token"),
      getToken: this.#getToken,
      tokenUrl: attribute("token-url"),
      baseUrl: attribute("base-url"),
      cdnBaseUrl: attribute("cdn-base-url"),
      humanCheck: this.#humanCheck,
      createUploadClient: this.#createUploadClient,
      upload: this.#upload,
      startAttachments: this.#startAttachments,
      theme: this.#theme,
      font: this.#font,
      messages: this.#messages,
      icons: this.#icons,
      classNames: this.#classNames,
      locale: this.locale,
      onChange: (text) => {
        this.#syncFormValue(text);
        this.#emit("calmlens-text-change", text);
      },
      onAttachmentsChange: (files) => {
        this.#syncFormValue(this.value);
        this.#emit("calmlens-attachments-change", files);
      },
      onSubmit: this.#onSubmit,
      onSubmitted: (result) => {
        this.#syncFormValue(this.value);
        this.#emit("calmlens-submitted", result);
      },
      onCancel:
        this.hasAttribute("cancelable") || this.hasAttribute("cancel-label")
          ? () => this.#emit("calmlens-cancel", undefined)
          : undefined,
      onError: (error) => this.#emit("calmlens-composer-error", error),
    };
    if (this.#widget) this.#widget.update(options);
    else this.#widget = createComposer(this, options);
    this.#syncFormValue(this.value);
  }
}

/** Defines `<calmlens-composer>`, if it isn't defined yet. */
export const defineCalmLensComposerElement = (): void => {
  if (typeof customElements === "undefined") return;
  if (!customElements.get("calmlens-composer")) {
    customElements.define("calmlens-composer", CalmLensComposerElement);
  }
};

/** A box to write a post in, for `attach`. */
export const composerWidget: AttachableWidget<
  ElementOptions<CalmLensComposerElement, (typeof COMPOSER_PROPERTIES)[number]>,
  CalmLensComposerElement
> = /* @__PURE__ */ createElementWidget({
  name: "composer",
  element: CalmLensComposerElement,
  optionNames: COMPOSER_PROPERTIES,
  preview: ({ cancelable, multiple = false, ...options }) =>
    renderComposerPreview({
      ...options,
      multiple,
      onCancel: cancelable || options.cancelLabel ? () => {} : undefined,
    }),
  root: (options) => serverRoot("composer", options),
});
