// `<calmlens-media-picker>`: the media picker as a web component.

import { type AttachableWidget, createElementWidget, type ElementOptions } from "../ui/Attach";
import type { WidgetClassNames } from "../ui/ClassNames";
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
import type { WidgetIcons } from "../ui/Icons";
import type { LocaleInput } from "../ui/Locale";
import type { CalmLensMessages } from "../ui/Messages";
import type { PickedAsset, PickerFetch, PickerPage, PickerTokenSource } from "../ui/picker/Api";
import { renderPickerPreview } from "../ui/picker/Preview";
import { createMediaPicker, type MediaPicker, type MediaPickerOptions } from "../ui/picker/Widget";
import { serverRoot } from "../ui/ServerTheme";
import type { SiteTheme } from "../ui/SiteTheme";

const PICKER_PROPERTIES = [
  "projectId",
  "token",
  "tokenUrl",
  "multiple",
  "maxSelected",
  "accept",
  "folderId",
  "crop",
  "sources",
  "defaultSelected",
  "initialPage",
  "baseUrl",
  "cancelable",
  "name",
  "disabled",
  "getToken",
  "icons",
  "classNames",
  "locale",
  "messages",
  "theme",
  "fetch",
] as const;

/**
 * `<calmlens-media-picker project-id="proj_…" token-url="/api/client-token">` lists a project's folders
 * and assets for your users to choose from, and dispatches `calmlens-select` with the chosen
 * assets (`{ id, url, … }[]`). Attributes: `project-id`, `token`, `token-url`, `multiple`,
 * `max-selected`, `accept`, `folder-id`, `crop`, `base-url`, and `name` (form-associated).
 * Properties: `getToken`, `crop` (also its options), `sources`, `defaultSelected`, `messages`,
 * `theme`, `fetch` and `selected`. Also dispatches `calmlens-cancel`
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
    "crop",
    "base-url",
    "cancelable",
    "name",
    "disabled",
    "locale",
  ];

  #internals = typeof this.attachInternals === "function" ? this.attachInternals() : undefined;
  #formDisabled = false;
  #upgrading = false;
  #picker?: MediaPicker;
  /** Set before connection. The first mount consumes this page. */
  declare initialPage?: PickerPage;
  /** Set before connection. The first mount chooses these. */
  declare defaultSelected?: MediaPickerOptions["defaultSelected"];
  #crop?: Exclude<MediaPickerOptions["crop"], boolean>;
  #sources?: MediaPickerOptions["sources"];
  #getToken?: PickerTokenSource;
  #icons?: WidgetIcons;
  #classNames?: WidgetClassNames;
  #locale?: LocaleInput;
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

  get crop(): MediaPickerOptions["crop"] {
    return this.#crop ?? this.hasAttribute("crop");
  }
  set crop(value: MediaPickerOptions["crop"]) {
    this.#crop = typeof value === "object" ? value : undefined;
    setBooleanAttr(this, "crop", Boolean(value));
    if (!this.#upgrading) this.#update();
  }

  /** Several places to choose from: folders, and files your page lists itself. */
  get sources(): MediaPickerOptions["sources"] {
    return this.#sources;
  }
  set sources(value: MediaPickerOptions["sources"]) {
    this.#sources = value;
    if (!this.#upgrading) this.#update();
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
  get classNames(): WidgetClassNames | undefined {
    return this.#classNames;
  }
  set classNames(value: WidgetClassNames | undefined) {
    this.#classNames = value;
    if (!this.#upgrading) this.#update();
  }
  get locale(): LocaleInput | undefined {
    return this.#locale ?? (this.getAttribute("locale") || undefined);
  }
  set locale(value: LocaleInput | undefined) {
    this.#locale = value;
    if (typeof value === "string") setStringAttr(this, "locale", value);
    else if (value === undefined) this.removeAttribute("locale");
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
      crop: this.crop,
      sources: this.#sources,
      defaultSelected: this.defaultSelected,
      baseUrl: this.baseUrl,
      icons: this.#icons,
      classNames: this.#classNames,
      locale: this.locale,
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
    if (!this.isConnected || (!this.projectId && !this.#sources)) return;
    if (this.#picker) this.#picker.update(this.#options());
    else {
      this.#picker = createMediaPicker(this, this.#options());
      this.initialPage = undefined;
    }
    this.#syncFormValue(this.selected);
  }
}

/** The media picker, for `attach`. */
export const mediaPickerWidget: AttachableWidget<
  ElementOptions<CalmLensMediaPickerElement, (typeof PICKER_PROPERTIES)[number], "projectId">,
  CalmLensMediaPickerElement
> = /* @__PURE__ */ createElementWidget({
  name: "media-picker",
  element: CalmLensMediaPickerElement,
  optionNames: PICKER_PROPERTIES,
  preview: ({ cancelable, ...options }) =>
    renderPickerPreview({
      ...options,
      // The element always listens for these
      onSelect: () => {},
      onCancel: cancelable ? () => {} : undefined,
    }),
  root: ({ theme }) => serverRoot("picker", { theme }),
});
