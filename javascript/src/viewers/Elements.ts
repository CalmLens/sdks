// The asset viewers (preview) as custom elements: `<calmlens-text>`,
// `<calmlens-document>` and `<calmlens-spreadsheet>`. Like `<calmlens-asset>`, they
// render into the page (no shadow DOM), so `calmlens/styles.css` and your own CSS apply.

import type { ViewerClaims } from "../client/CalmLensTypes";
import { type AttachableWidget, createElementWidget, type ElementOptions } from "../ui/Attach";
import type { WidgetClassNames } from "../ui/ClassNames";
import {
  BaseElement,
  claimsAttribute,
  dispatchElementEvent,
  numberAttribute,
  setNumberAttr,
  setStringAttr,
  upgradeProperties,
} from "../ui/ElementUtils";
import type { WidgetIcons } from "../ui/Icons";
import type { LocaleInput } from "../ui/Locale";
import {
  ASSET_VIEWERS,
  type AssetViewer,
  type AssetViewerName,
  type AssetViewerOptionsByKind,
  type PdfAssetOptions,
  type SpreadsheetViewerOptions,
  type ViewerAsset,
  type ViewerMessages,
} from "../ui/viewers";
import { renderViewerPreview, viewerServerRoot } from "../ui/viewers/Preview";

const VIEWERS_PROPERTIES = [
  "src",
  "label",
  "viewerClaims",
  "pageSize",
  "initialPage",
  "asset",
  "onExpired",
  "getText",
  "text",
  "icons",
  "messages",
  "classNames",
  "locale",
  "pdf",
] as const;

/**
 * An asset viewer element. Set the `src` attribute to the asset URL (public or signed) and the
 * `asset` property to its display info or the asset from the API, and `onExpired` to refresh a
 * signed URL; other attributes: `label`, `viewer-claims` (JSON), `page-size` (spreadsheets) and
 * `initial-page` (documents). The `text` and `getText` properties supply text and spreadsheet
 * viewers' text, `messages` replaces their text and `pdf` sets where pdf.js loads its files from.
 * Dispatches `calmlens-unavailable` when the viewer cannot show the asset.
 */
abstract class ViewerElement<K extends AssetViewerName> extends BaseElement {
  static observedAttributes = [
    "src",
    "label",
    "viewer-claims",
    "page-size",
    "initial-page",
    "locale",
  ];

  protected abstract readonly kind: K;
  #viewer?: AssetViewer<AssetViewerOptionsByKind[K]>;
  #upgrading = false;
  #asset?: ViewerAsset;
  #onExpired?: () => string | Promise<string>;
  #getText?: () => Promise<string>;
  #text?: string;
  #icons?: WidgetIcons;
  #messages?: Partial<ViewerMessages>;
  #pdf?: PdfAssetOptions;
  #classNames?: WidgetClassNames;
  #locale?: LocaleInput;

  get src(): string {
    return this.getAttribute("src") ?? "";
  }
  set src(value: string) {
    setStringAttr(this, "src", value);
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

  get pageSize(): number | undefined {
    return numberAttribute(this, "page-size");
  }
  set pageSize(value: number | undefined) {
    setNumberAttr(this, "page-size", value);
  }

  get initialPage(): number | undefined {
    return numberAttribute(this, "initial-page");
  }
  set initialPage(value: number | undefined) {
    setNumberAttr(this, "initial-page", value);
  }

  /** The asset to show, from the API. */
  get asset(): ViewerAsset | undefined {
    return this.#asset;
  }
  set asset(value: ViewerAsset | undefined) {
    this.#asset = value;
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

  /** Reads a text or spreadsheet viewer's text yourself. */
  get getText(): (() => Promise<string>) | undefined {
    return this.#getText;
  }
  set getText(value: (() => Promise<string>) | undefined) {
    this.#getText = value;
    if (!this.#upgrading) this.#render();
  }

  /** Text your app already has, for a text or spreadsheet viewer. */
  get text(): string | undefined {
    return this.#text;
  }
  set text(value: string | undefined) {
    this.#text = value;
    if (!this.#upgrading) this.#render();
  }

  get messages(): Partial<ViewerMessages> | undefined {
    return this.#messages;
  }
  set messages(value: Partial<ViewerMessages> | undefined) {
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

  /** Your own CSS classes by part name, with `root` for the element itself. */
  get classNames(): WidgetClassNames | undefined {
    return this.#classNames;
  }
  set classNames(value: WidgetClassNames | undefined) {
    this.#classNames = value;
    if (!this.#upgrading) this.#render();
  }

  /** The language of its text: a registered tag or a `CalmLensLocale`. Also the `locale` attribute. */
  get locale(): LocaleInput | undefined {
    return this.#locale ?? (this.getAttribute("locale") || undefined);
  }
  set locale(value: LocaleInput | undefined) {
    this.#locale = typeof value === "string" ? undefined : value;
    setStringAttr(this, "locale", typeof value === "string" ? value : undefined);
    if (!this.#upgrading) this.#render();
  }

  /** Where a document viewer's pdf.js loads its worker, fonts and decoders from. */
  get pdf(): PdfAssetOptions | undefined {
    return this.#pdf;
  }
  set pdf(value: PdfAssetOptions | undefined) {
    this.#pdf = value;
    if (!this.#upgrading) this.#render();
  }

  connectedCallback() {
    this.#upgrading = true;
    try {
      upgradeProperties(this, VIEWERS_PROPERTIES);
    } finally {
      this.#upgrading = false;
    }
    this.#render();
  }

  attributeChangedCallback() {
    if (!this.#upgrading) this.#render();
  }

  disconnectedCallback() {
    this.#viewer?.destroy();
    this.#viewer = undefined;
  }

  #render() {
    const src = this.getAttribute("src");
    if (!this.isConnected || !this.#asset || !src) return;
    const options = {
      src,
      asset: this.#asset,
      onExpired: this.#onExpired,
      onUnavailable: () => dispatchElementEvent(this, "calmlens-unavailable"),
      getText: this.#getText,
      text: this.#text,
      icons: this.#icons,
      messages: this.#messages,
      classNames: this.#classNames,
      locale: this.locale,
      pdf: this.#pdf,
      label: this.getAttribute("label") ?? undefined,
      viewerClaims: claimsAttribute(this),
      pageSize: numberAttribute(this, "page-size"),
      initialPage: numberAttribute(this, "initial-page"),
    } as AssetViewerOptionsByKind[K];
    if (this.#viewer) this.#viewer.update(options);
    else
      this.#viewer = ASSET_VIEWERS[this.kind](this, options as never) as AssetViewer<
        AssetViewerOptionsByKind[K]
      >;
  }
}

/** `<calmlens-text>`: text, escaped, in a scrolling region. */
export class CalmLensTextElement extends ViewerElement<"text"> {
  protected readonly kind = "text";
}
/** `<calmlens-document>`: a PDF a page at a time, with pdf.js loaded lazily. */
export class CalmLensDocumentElement extends ViewerElement<"document"> {
  protected readonly kind = "document";
}
/** `<calmlens-spreadsheet>`: a spreadsheet's sheets as tabs and paged tables. */
export class CalmLensSpreadsheetElement extends ViewerElement<"spreadsheet"> {
  protected readonly kind = "spreadsheet";
}

/** @deprecated Use `<calmlens-text>`, a `CalmLensTextElement`. */
export class CalmLensTextViewerElement extends CalmLensTextElement {}
/** @deprecated Use `<calmlens-document>`, a `CalmLensDocumentElement`. */
export class CalmLensDocumentViewerElement extends CalmLensDocumentElement {}
/** @deprecated Use `<calmlens-spreadsheet>`, a `CalmLensSpreadsheetElement`. */
export class CalmLensSpreadsheetViewerElement extends CalmLensSpreadsheetElement {}

const ELEMENTS = {
  "calmlens-text": CalmLensTextElement,
  "calmlens-document": CalmLensDocumentElement,
  "calmlens-spreadsheet": CalmLensSpreadsheetElement,
  "calmlens-text-viewer": CalmLensTextViewerElement,
  "calmlens-document-viewer": CalmLensDocumentViewerElement,
  "calmlens-spreadsheet-viewer": CalmLensSpreadsheetViewerElement,
} as const;

/** Defines the asset viewer elements, if they aren't defined yet. */
export const defineCalmLensViewerElements = (): void => {
  if (typeof customElements === "undefined") return;
  for (const [name, element] of Object.entries(ELEMENTS)) {
    if (!customElements.get(name)) customElements.define(name, element);
  }
};

type ViewerPreview = Partial<Omit<SpreadsheetViewerOptions, "src">> & { src?: string };

/** The server's HTML for each kind, once there's an asset to show, as the elements do. */
const onServer = (kind: "text" | "document" | "spreadsheet") => {
  const ready = ({ asset, src, ...options }: ViewerPreview) =>
    asset && src ? { ...options, asset, src } : undefined;
  return {
    preview: (given: ViewerPreview) => {
      const options = ready(given);
      return options ? renderViewerPreview(kind, options) : "";
    },
    root: (given: ViewerPreview) => {
      const options = ready(given);
      return options && viewerServerRoot(kind, options);
    },
  };
};

/** The text viewer, for `attach`. */
export const textWidget: AttachableWidget<
  ElementOptions<CalmLensTextElement, (typeof VIEWERS_PROPERTIES)[number], "src">,
  CalmLensTextElement
> = /* @__PURE__ */ createElementWidget({
  name: "text",
  element: CalmLensTextElement,
  optionNames: VIEWERS_PROPERTIES,
  ...onServer("text"),
});

/** The document viewer, for `attach`. */
export const documentWidget: AttachableWidget<
  ElementOptions<CalmLensDocumentElement, (typeof VIEWERS_PROPERTIES)[number], "src">,
  CalmLensDocumentElement
> = /* @__PURE__ */ createElementWidget({
  name: "document",
  element: CalmLensDocumentElement,
  optionNames: VIEWERS_PROPERTIES,
  ...onServer("document"),
});

/** The spreadsheet viewer, for `attach`. */
export const spreadsheetWidget: AttachableWidget<
  ElementOptions<CalmLensSpreadsheetElement, (typeof VIEWERS_PROPERTIES)[number], "src">,
  CalmLensSpreadsheetElement
> = /* @__PURE__ */ createElementWidget({
  name: "spreadsheet",
  element: CalmLensSpreadsheetElement,
  optionNames: VIEWERS_PROPERTIES,
  ...onServer("spreadsheet"),
});

/** @deprecated Use `textWidget`. */
export const textViewerWidget: AttachableWidget<
  ElementOptions<CalmLensTextElement, (typeof VIEWERS_PROPERTIES)[number], "src">,
  CalmLensTextElement
> = /* @__PURE__ */ createElementWidget({
  name: "text-viewer",
  element: CalmLensTextViewerElement,
  optionNames: VIEWERS_PROPERTIES,
  ...onServer("text"),
});

/** @deprecated Use `documentWidget`. */
export const documentViewerWidget: AttachableWidget<
  ElementOptions<CalmLensDocumentElement, (typeof VIEWERS_PROPERTIES)[number], "src">,
  CalmLensDocumentElement
> = /* @__PURE__ */ createElementWidget({
  name: "document-viewer",
  element: CalmLensDocumentViewerElement,
  optionNames: VIEWERS_PROPERTIES,
  ...onServer("document"),
});

/** @deprecated Use `spreadsheetWidget`. */
export const spreadsheetViewerWidget: AttachableWidget<
  ElementOptions<CalmLensSpreadsheetElement, (typeof VIEWERS_PROPERTIES)[number], "src">,
  CalmLensSpreadsheetElement
> = /* @__PURE__ */ createElementWidget({
  name: "spreadsheet-viewer",
  element: CalmLensSpreadsheetViewerElement,
  optionNames: VIEWERS_PROPERTIES,
  ...onServer("spreadsheet"),
});
