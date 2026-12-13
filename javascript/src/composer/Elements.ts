// `<calmlens-composer>`: the text and media composer widget as a custom element.

import type { ComposerMessages } from "../ui/composer/Messages";
import {
  type ComposerBundleStart,
  type ComposerOptions,
  type ComposerSubmission,
  type ComposerSubmittedResult,
  type ComposerWidget,
  createComposer,
} from "../ui/composer/Widget";
import type { WidgetIcons } from "../ui/Icons";
import type { SiteTheme, SiteThemeFont } from "../ui/SiteTheme";
import type { UploadControllerOptions } from "../ui/UploadController";

const BaseElement = (
  typeof HTMLElement === "undefined" ? class {} : HTMLElement
) as typeof HTMLElement;

const numberAttribute = (element: Element, name: string) => {
  const value = element.getAttribute(name);
  return value === null || value === "" ? undefined : Number(value);
};

const PROPERTIES = [
  "value",
  "token",
  "humanCheck",
  "createUploadClient",
  "upload",
  "startAttachments",
  "theme",
  "font",
  "messages",
  "icons",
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
 * Dispatches `calmlens-submitted`, `calmlens-text-change`, `calmlens-attachments-change`,
 * `calmlens-cancel`, and `calmlens-composer-error`.
 */
export class CalmLensComposerElement extends BaseElement {
  static observedAttributes = [
    "value",
    "default-value",
    "label",
    "placeholder",
    "rows",
    "max-length",
    "accept",
    "multiple",
    "max-files",
    "max-file-size",
    "allow-empty",
    "no-clear-on-submit",
    "disabled",
    "submit-label",
    "cancel-label",
    "no-attachments",
    "uploader-id",
    "token",
    "token-url",
    "base-url",
    "cdn-base-url",
    "cancelable",
  ];

  #widget?: ComposerWidget;
  #tokenProp?: UploadControllerOptions<File>["token"];
  #humanCheck?: UploadControllerOptions<File>["humanCheck"];
  #createUploadClient?: UploadControllerOptions<File>["createClient"];
  #upload?: UploadControllerOptions<File>["upload"];
  #startAttachments?: () => Promise<ComposerBundleStart>;
  #theme?: SiteTheme | null;
  #font?: SiteThemeFont;
  #messages?: Partial<ComposerMessages>;
  #icons?: WidgetIcons;
  #onSubmit?: (submission: ComposerSubmission) => void | Promise<void>;

  get value(): string {
    return this.#widget?.value ?? this.getAttribute("value") ?? "";
  }
  set value(value: string) {
    if (this.getAttribute("value") !== value) this.setAttribute("value", value);
    this.#render();
  }

  get files(): readonly File[] {
    return this.#widget?.files ?? [];
  }

  get token(): UploadControllerOptions<File>["token"] {
    return this.#tokenProp ?? this.getAttribute("token") ?? undefined;
  }
  set token(value: UploadControllerOptions<File>["token"]) {
    this.#tokenProp = value;
    this.#render();
  }

  get humanCheck(): UploadControllerOptions<File>["humanCheck"] {
    return this.#humanCheck;
  }
  set humanCheck(value: UploadControllerOptions<File>["humanCheck"]) {
    this.#humanCheck = value;
    this.#render();
  }

  get createUploadClient(): UploadControllerOptions<File>["createClient"] {
    return this.#createUploadClient;
  }
  set createUploadClient(value: UploadControllerOptions<File>["createClient"]) {
    this.#createUploadClient = value;
    this.#render();
  }

  get upload(): UploadControllerOptions<File>["upload"] {
    return this.#upload;
  }
  set upload(value: UploadControllerOptions<File>["upload"]) {
    this.#upload = value;
    this.#render();
  }

  get startAttachments(): (() => Promise<ComposerBundleStart>) | undefined {
    return this.#startAttachments;
  }
  set startAttachments(value: (() => Promise<ComposerBundleStart>) | undefined) {
    this.#startAttachments = value;
    this.#render();
  }

  get theme(): SiteTheme | null | undefined {
    return this.#theme;
  }
  set theme(value: SiteTheme | null | undefined) {
    this.#theme = value;
    this.#render();
  }

  get font(): SiteThemeFont | undefined {
    return this.#font;
  }
  set font(value: SiteThemeFont | undefined) {
    this.#font = value;
    this.#render();
  }

  get messages(): Partial<ComposerMessages> | undefined {
    return this.#messages;
  }
  set messages(value: Partial<ComposerMessages> | undefined) {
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

  get onSubmit(): ((submission: ComposerSubmission) => void | Promise<void>) | undefined {
    return this.#onSubmit;
  }
  set onSubmit(value: ((submission: ComposerSubmission) => void | Promise<void>) | undefined) {
    this.#onSubmit = value;
    this.#render();
  }

  clear(): void {
    this.#widget?.clear();
  }

  focus(): void {
    this.#widget?.focus();
  }

  connectedCallback() {
    const record = this as unknown as Record<string, unknown>;
    for (const name of PROPERTIES) {
      if (!Object.hasOwn(this, name)) continue;
      const value = record[name];
      delete record[name];
      record[name] = value;
    }
    this.#render();
  }

  attributeChangedCallback() {
    this.#render();
  }

  disconnectedCallback() {
    this.#widget?.destroy();
    this.#widget = undefined;
  }

  #emit<K extends keyof CalmLensComposerEvents>(type: K, detail: CalmLensComposerEvents[K]) {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true }));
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
      accept: attribute("accept"),
      multiple: this.hasAttribute("multiple"),
      maxFiles: numberAttribute(this, "max-files"),
      maxFileSize: numberAttribute(this, "max-file-size"),
      allowEmpty: this.hasAttribute("allow-empty"),
      clearOnSubmit: !this.hasAttribute("no-clear-on-submit"),
      disabled: this.hasAttribute("disabled"),
      submitLabel: attribute("submit-label"),
      cancelLabel: attribute("cancel-label"),
      attachments: !this.hasAttribute("no-attachments"),
      uploaderId: attribute("uploader-id"),
      token: this.#tokenProp ?? attribute("token"),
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
      onChange: (text) => this.#emit("calmlens-text-change", text),
      onAttachmentsChange: (files) => this.#emit("calmlens-attachments-change", files),
      onSubmit: this.#onSubmit,
      onSubmitted: (result) => this.#emit("calmlens-submitted", result),
      onCancel:
        this.hasAttribute("cancelable") || this.hasAttribute("cancel-label")
          ? () => this.#emit("calmlens-cancel", undefined)
          : undefined,
      onError: (error) => this.#emit("calmlens-composer-error", error),
    };
    if (this.#widget) this.#widget.update(options);
    else this.#widget = createComposer(this, options);
  }
}

/** Defines `<calmlens-composer>`, if it isn't defined yet. */
export const defineCalmLensComposerElement = (): void => {
  if (typeof customElements === "undefined") return;
  if (!customElements.get("calmlens-composer")) {
    customElements.define("calmlens-composer", CalmLensComposerElement);
  }
};

defineCalmLensComposerElement();

declare global {
  interface HTMLElementTagNameMap {
    "calmlens-composer": CalmLensComposerElement;
  }
  interface HTMLElementEventMap {
    "calmlens-submitted": CustomEvent<ComposerSubmittedResult>;
    "calmlens-text-change": CustomEvent<string>;
    "calmlens-attachments-change": CustomEvent<readonly File[]>;
    "calmlens-composer-error": CustomEvent<unknown>;
  }
}
