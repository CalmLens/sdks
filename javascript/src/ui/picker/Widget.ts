// The media picker, framework-free so `<calmlens-media-picker>` and the React, Vue and Svelte
// components mount the same one: a project's folders and assets, a search box, and a grid to choose
// one asset or several from, which returns each one's ID and URL. The client token decides what else
// it offers: adding files, renaming and describing them, and deleting them.

import { html, nothing, render, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { repeat } from "lit-html/directives/repeat.js";
import { canCrop } from "../BrowserCrop";
import { createUploadController, type UploadItem } from "../BrowserUpload";
import type { ImageCrop } from "../cropper/CropArea";
import { type CropPanel, createCropPanel, loadCropImage } from "../cropper/Panel";
import { pageDraw } from "../Dom";
import { toInputAccept } from "../FileAccept";
import { createFileIconSvg, fileIconMarkup, getFileIcon } from "../FileIcons";
import type { WidgetIcons } from "../Icons";
import {
  type CalmLensMessages,
  describeUploadItem,
  formatMessage,
  resolveMessages,
} from "../Messages";
import { ServerRoot } from "../MountedWidget";
import type { NoticeTone } from "../Notice";
import { isSafeMediaUrl } from "../SafeUrl";
import { type Markup, templateHtml } from "../ServerHtml";
import { applySiteTheme, type SiteTheme } from "../SiteTheme";
import type { CropOptions, UploadController } from "../UploadController";
import { buttonTemplate, errorTemplate, iconTemplate, loadingTemplate } from "../WidgetTemplates";
import {
  type PickedAsset,
  PickerApi,
  PickerApiError,
  type PickerFetch,
  type PickerFolder,
  type PickerPage,
  type PickerPermissions,
  type PickerTokenSource,
} from "./Api";

export interface MediaPickerOptions {
  /** The project's ID, `proj_…`, whose assets are listed. */
  projectId: string;
  /** A first page already authorized for this reader, project, folder and filter. */
  initialPage?: PickerPage;
  /**
   * A client token (`clct_…`) from your server (`clientTokens.sign`) with `read`. The picker offers
   * what else it allows: `upload` adds files, `update` renames and describes them, `delete` deletes
   * them, and `read.includeUnavailable` lists files that are still being checked or unavailable.
   */
  token?: string;
  /** Returns a fresh client token from your server, when there's no `token` and once it expires. */
  getToken?: PickerTokenSource;
  /** An endpoint on your server that answers a `POST` of `{ projectId }` with `{ token }`. */
  tokenUrl?: string;
  /** Lets more than one asset be chosen. Defaults to `false`. */
  multiple?: boolean;
  /** The most assets that can be chosen with `multiple`. */
  maxSelected?: number;
  /** File types to list, comma-separated: `image`, `video/mp4`, `.pdf`. */
  accept?: string;
  /** The folder ID shown first (`fldr_…`). Defaults to the token's root folder or project root. */
  folderId?: string;
  /**
   * Lets the reader choose which part of an image to use. The file isn't changed: each chosen asset
   * comes with its `crop`, to save with it and show with `cropTransform(crop)`.
   */
  crop?: boolean | Pick<CropOptions, "aspectRatio" | "shapes">;
  /** Assets chosen to begin with, such as the ones your app saved, with their crops. */
  defaultSelected?: readonly { id: string; crop?: ImageCrop | null }[];
  /** The API's base URL, for local development. */
  baseUrl?: string;
  messages?: Partial<CalmLensMessages>;
  icons?: WidgetIcons;
  /**
   * The project's theme, as the comments widget takes it: its colours are worked out for contrast
   * and drawn with the picker's own background.
   */
  theme?: SiteTheme | null;
  /** Called with the chosen assets when the select button is pressed. The button shows only with it. */
  onSelect?: (assets: PickedAsset[]) => void;
  /** Called when the cancel button is pressed. The button shows only with `onCancel`. */
  onCancel?: () => void;
  /** Called whenever the chosen assets change. */
  onSelectionChange?: (assets: PickedAsset[]) => void;
  /** The `fetch` to call, such as a test's. */
  fetch?: PickerFetch;
}

/** Every option the picker reads; the bindings pass anything else to the element. */
export const MEDIA_PICKER_OPTION_NAMES = [
  "projectId",
  "initialPage",
  "token",
  "getToken",
  "tokenUrl",
  "multiple",
  "maxSelected",
  "accept",
  "folderId",
  "crop",
  "defaultSelected",
  "baseUrl",
  "messages",
  "icons",
  "theme",
  "onSelect",
  "onCancel",
  "onSelectionChange",
  "fetch",
] as const satisfies readonly (keyof MediaPickerOptions)[];

export interface MediaPicker {
  /** Shows the latest options; the list loads again only when the project, token source or filter changed. */
  update(options: MediaPickerOptions): void;
  /** The chosen assets. */
  readonly selected: readonly PickedAsset[];
  /** Clears the choice. */
  clearSelection(): void;
  destroy(): void;
}

const SEARCH_DELAY_MS = 250;
const THUMB_SIZE = 40;

const sameRecord = <T extends Record<string, unknown>>(
  first: T | undefined,
  second: T | undefined,
): boolean => {
  if (first === second) return true;
  if (!first || !second) return false;
  const keys = Object.keys(first);
  if (keys.length !== Object.keys(second).length) return false;
  for (const key of keys) {
    if (!Object.hasOwn(second, key) || first[key] !== second[key]) return false;
  }
  return true;
};

/** How soon to look again at files that are being checked, and the longest wait between looks. */
const CHECK_AGAIN_MS = 3000;
const CHECK_AGAIN_MAX_MS = 30_000;
/** The most files one look can ask for. */
const CHECK_AGAIN_FILES = 100;

const isAvailable = (asset: PickedAsset) => !asset.status || asset.status === "available";

/** What takes the place of the files while one of them is changed. */
type PickerPanel = { asset: PickedAsset; busy?: boolean; errorCode?: string } & (
  | { kind: "crop"; crop?: CropPanel; failed?: boolean }
  | { kind: "edit"; name: string; altText: string }
  | { kind: "delete" }
);

let nextPickerId = 0;

class Picker implements MediaPicker {
  readonly #root: HTMLElement;
  readonly #renderBefore!: Comment;
  #options: MediaPickerOptions;
  #api: PickerApi;
  #apiKey: string;
  #themeKey: string;
  #iconsSig: string;
  #messages: CalmLensMessages;
  readonly #id: string;

  #rootFolderId: string | undefined;
  #trail: PickerFolder[] = [];
  #search = "";
  #searchInputValue = "";
  #items: PickedAsset[] = [];
  #folders: PickerFolder[] = [];
  #cursor: string | null | undefined;
  #loading = false;
  #errorCode: string | undefined;
  #announcement = "";
  #selected = new Map<string, PickedAsset>();
  readonly #crops = new Map<string, ImageCrop>();
  /** Files listed first where the picker opened: the ones it began with, and new uploads. */
  #first: PickedAsset[] = [];
  #panel: PickerPanel | undefined;
  #uploads: UploadController<File> | undefined;
  #uploadsKey = "";
  /** Finished uploads looked up already, with whether the token can list them. */
  readonly #lookedUp = new Map<string, "listing" | "unlisted">();
  /** New uploads to choose once they've been checked. */
  readonly #chooseWhenReady = new Set<string>();
  #checkTimer: ReturnType<typeof setTimeout> | undefined;
  #checkDelay = CHECK_AGAIN_MS;
  #dragging = false;
  /** The asset whose option is in the tab order. */
  #active: string | undefined;
  #request: AbortController | undefined;
  #searchTimer: ReturnType<typeof setTimeout> | undefined;
  #destroyed = false;
  readonly #fileIcons = new Map<string, { sig: string; node: SVGSVGElement }>();

  constructor(root: HTMLElement, options: MediaPickerOptions) {
    this.#root = root;
    this.#options = options;
    this.#messages = resolveMessages(options.messages);
    this.#api = this.#createApi();
    this.#apiKey = this.#apiKeyOf(options);
    this.#themeKey = JSON.stringify(options.theme ?? null);
    this.#iconsSig = JSON.stringify(options.icons ?? null);
    this.#rootFolderId = options.folderId;
    this.#trail = [];
    const { initialPage } = options;
    if (initialPage) {
      this.#items = [...initialPage.items];
      this.#folders = [...initialPage.folders];
      this.#cursor = initialPage.nextCursor;
    }
    const server = ServerRoot.is(root);
    this.#id = `calmlens-picker-${server ? "server" : ++nextPickerId}`;
    if (server) {
      this.#loading = !initialPage;
      return;
    }

    root.setAttribute("data-cl-widget", "picker");
    // Render before a per-instance marker so destroy() + remount on the same element gets a fresh lit-html part.
    this.#renderBefore = root.ownerDocument.createComment("");
    root.replaceChildren(this.#renderBefore);
    this.#applyTheme();
    if (initialPage) {
      this.#render();
      // What the token allows isn't known until there is one.
      if (!options.token)
        void this.#api.ready().then(
          () => this.#render(),
          () => {},
        );
    } else void this.#load();
    void this.#loadDefaultSelected();
  }

  /** The first page, or that it's loading, for a server to send. */
  html(): string {
    return templateHtml(this.#template());
  }

  #applyTheme() {
    applySiteTheme(this.#root, this.#options.theme ?? undefined);
  }

  /** Only files everyone can see, each with its crop. */
  get selected(): readonly PickedAsset[] {
    return [...this.#selected.values()].filter(isAvailable).map((asset) => {
      const crop = this.#crops.get(asset.id);
      return crop ? { ...asset, crop } : asset;
    });
  }

  /** What the token allows, on a page: a server draws the picker before anything is allowed. */
  get #permissions(): PickerPermissions | undefined {
    return ServerRoot.is(this.#root) ? undefined : this.#api.permissions;
  }

  get #visible(): PickedAsset[] {
    if (this.#search || this.#trail.length) return this.#items;
    const first = new Set(this.#first.map((asset) => asset.id));
    return first.size
      ? [...this.#first, ...this.#items.filter((asset) => !first.has(asset.id))]
      : this.#items;
  }

  async #loadDefaultSelected() {
    const { defaultSelected = [], multiple } = this.#options;
    const wanted = multiple ? defaultSelected : defaultSelected.slice(0, 1);
    if (!wanted.length) return;
    const api = this.#api;
    const found = await api.get(wanted.map(({ id }) => id)).catch(() => []);
    // The reader may have chosen something else by now.
    if (this.#destroyed || api !== this.#api || this.#selected.size) return;
    const byId = new Map(found.map((asset) => [asset.id, asset]));
    for (const { id, crop } of wanted) {
      const asset = byId.get(id);
      if (!asset) continue;
      this.#selected.set(id, asset);
      this.#first.push(asset);
      if (crop) this.#crops.set(id, crop);
    }
    this.#render();
  }

  #apiKeyOf(options: MediaPickerOptions) {
    return JSON.stringify([
      options.projectId,
      options.token,
      options.tokenUrl,
      options.baseUrl,
      options.accept,
    ]);
  }

  #createApi() {
    const { projectId, token, tokenUrl, baseUrl, fetch } = this.#options;
    return new PickerApi({
      projectId,
      token,
      tokenUrl,
      baseUrl,
      fetch,
      // Read at call time, so a changed function is used without listing again.
      getToken: this.#options.getToken ? () => this.#options.getToken!() : undefined,
    });
  }

  update(options: MediaPickerOptions) {
    const previous = this.#options;
    const prevMessages = this.#messages;
    this.#options = options;
    this.#messages = resolveMessages(options.messages);
    const messagesChanged = !sameRecord(prevMessages, this.#messages);
    const key = this.#apiKeyOf(options);
    let reload = false;
    let selectionCleared = false;
    if (key !== this.#apiKey || Boolean(options.getToken) !== Boolean(previous.getToken)) {
      this.#apiKey = key;
      this.#api = this.#createApi();
      selectionCleared = this.#selected.size > 0;
      this.#selected.clear();
      this.#crops.clear();
      this.#first = [];
      this.#closePanel(false);
      this.#stopUploads();
      reload = true;
    }
    if (
      (options.folderId ?? undefined) !== (previous.folderId ?? undefined) ||
      key !== this.#apiKey
    ) {
      this.#rootFolderId = options.folderId;
      this.#trail = [];
      reload = true;
    }
    if (reload) clearTimeout(this.#searchTimer);
    let selectionTrimmed = false;
    if (!options.multiple && this.#selected.size > 1) {
      const [first] = this.#selected;
      this.#selected = new Map([first!]);
      selectionTrimmed = true;
    }
    const nextThemeKey = JSON.stringify(options.theme ?? null);
    if (nextThemeKey !== this.#themeKey) {
      this.#themeKey = nextThemeKey;
      this.#applyTheme();
    }
    const iconsChanged = !sameRecord(
      options.icons as Record<string, unknown> | undefined,
      previous.icons as Record<string, unknown> | undefined,
    );
    if (iconsChanged) {
      this.#iconsSig = JSON.stringify(options.icons ?? null);
      this.#fileIcons.clear();
    }
    const multipleChanged = Boolean(options.multiple) !== Boolean(previous.multiple);
    const visualChanged =
      reload ||
      messagesChanged ||
      multipleChanged ||
      iconsChanged ||
      selectionCleared ||
      selectionTrimmed ||
      Boolean(options.crop) !== Boolean(previous.crop) ||
      Boolean(options.onSelect) !== Boolean(previous.onSelect) ||
      Boolean(options.onCancel) !== Boolean(previous.onCancel);
    if (reload) void this.#load();
    else if (visualChanged) this.#render();
    if (selectionCleared || selectionTrimmed) {
      this.#options.onSelectionChange?.([...this.selected]);
    }
  }

  clearSelection() {
    this.#selected.clear();
    this.#crops.clear();
    this.#selectionChanged();
  }

  destroy() {
    this.#destroyed = true;
    clearTimeout(this.#searchTimer);
    clearTimeout(this.#checkTimer);
    this.#closePanel(false);
    this.#stopUploads();
    this.#request?.abort();
    this.#fileIcons.clear();
    applySiteTheme(this.#root, undefined);
    render(nothing, this.#root, { renderBefore: this.#renderBefore });
    this.#root.replaceChildren();
    this.#root.removeAttribute("data-cl-widget");
  }

  #gridElement(): HTMLElement | null {
    return this.#root.querySelector<HTMLElement>(`#${CSS.escape(this.#id)}-grid`);
  }

  async #load(more = false) {
    const doc = this.#root.ownerDocument;
    const moreButton = this.#root.querySelector<HTMLElement>('[data-cl-part="picker-more-button"]');
    const wasMoreFocused = more && Boolean(moreButton && doc.activeElement === moreButton);
    const prevCount = this.#items.length;

    this.#request?.abort();
    const request = new AbortController();
    this.#request = request;
    this.#loading = true;
    this.#errorCode = undefined;
    if (!more) {
      this.#items = [];
      this.#folders = [];
      this.#cursor = undefined;
      this.#active = undefined;
    }
    this.#render();
    try {
      const page = await this.#api.list(
        {
          folderId: this.#trail.at(-1)?.id ?? this.#rootFolderId,
          search: this.#search,
          accept: this.#options.accept,
          cursor: more ? this.#cursor : undefined,
        },
        request.signal,
      );
      if (request.signal.aborted || this.#destroyed) return;
      const known = new Set(this.#items.map((item) => item.id));
      this.#items = [...this.#items, ...page.items.filter((item) => !known.has(item.id))];
      if (!more) this.#folders = this.#search ? [] : page.folders;
      this.#cursor = page.nextCursor;
      const count = this.#items.length;
      this.#announcement = `${new Intl.NumberFormat().format(count)} ${
        count === 1 ? this.#messages.pickerFile : this.#messages.pickerFiles
      }`;
    } catch (error) {
      if (request.signal.aborted || this.#destroyed) return;
      this.#errorCode = error instanceof PickerApiError ? error.code : "sdk/network-error";
      this.#announcement = "";
    }
    if (this.#destroyed) return;
    this.#loading = false;
    this.#checkDelay = CHECK_AGAIN_MS;
    this.#render();
    this.#checkAgainLater();

    if (wasMoreFocused && !this.#cursor && !this.#errorCode) {
      const nextFocusId = this.#items[prevCount]?.id ?? this.#active;
      if (nextFocusId) {
        this.#active = nextFocusId;
        this.#render();
        this.#focusActive();
      } else {
        this.#root.querySelector<HTMLElement>('[data-cl-part="picker-search"]')?.focus();
      }
    }
  }

  #openTrail(trail: PickerFolder[], restoreFocusFrom?: "folder" | "crumb") {
    clearTimeout(this.#searchTimer);
    this.#trail = trail;
    this.#search = "";
    this.#searchInputValue = "";
    void this.#load().then(() => {
      if (this.#destroyed || !restoreFocusFrom) return;
      const doc = this.#root.ownerDocument;
      if (doc.activeElement && this.#root.contains(doc.activeElement)) return;
      if (restoreFocusFrom === "folder") {
        const currentCrumb =
          this.#root.querySelector<HTMLElement>(
            '[data-cl-part="picker-crumb"][aria-current="location"]',
          ) ?? this.#root.querySelector<HTMLElement>('[data-cl-part="picker-search"]');
        currentCrumb?.focus();
      }
    });
  }

  #toggle(asset: PickedAsset) {
    const { multiple, maxSelected } = this.#options;
    if (this.#selected.has(asset.id)) this.#selected.delete(asset.id);
    else if (!multiple) this.#selected = new Map([[asset.id, asset]]);
    else if (maxSelected === undefined || this.#selected.size < maxSelected)
      this.#selected.set(asset.id, asset);
    else return;
    this.#active = asset.id;
    this.#selectionChanged();
  }

  #selectionChanged() {
    this.#render();
    this.#options.onSelectionChange?.([...this.selected]);
  }

  get #canSelect() {
    return this.#selected.size > 0 && [...this.#selected.values()].every(isAvailable);
  }

  #select() {
    if (this.#canSelect) this.#options.onSelect?.([...this.selected]);
  }

  /** Uses the latest copy of files already shown or chosen. */
  #replace(assets: readonly PickedAsset[]) {
    const byId = new Map(assets.map((asset) => [asset.id, asset]));
    const latest = (asset: PickedAsset) => byId.get(asset.id) ?? asset;
    this.#items = this.#items.map(latest);
    this.#first = this.#first.map(latest);
    let chosen = false;
    for (const id of this.#selected.keys()) {
      const asset = byId.get(id);
      if (!asset) continue;
      this.#selected.set(id, asset);
      chosen = true;
    }
    if (chosen) this.#selectionChanged();
    else this.#render();
  }

  /** Looks again at listed files that are still being checked, less often the longer they take. */
  #checkAgainLater() {
    clearTimeout(this.#checkTimer);
    const checking = this.#visible.filter((asset) => asset.status === "checking");
    if (this.#destroyed || !checking.length) return;
    this.#checkTimer = setTimeout(async () => {
      const api = this.#api;
      const found = await api
        .get(checking.slice(0, CHECK_AGAIN_FILES).map((asset) => asset.id))
        .catch(() => []);
      if (this.#destroyed || api !== this.#api) return;
      const settled = found.filter((asset) => asset.status !== "checking");
      if (settled.length) this.#replace(settled);
      for (const asset of settled) if (this.#chooseWhenReady.delete(asset.id)) this.#choose(asset);
      this.#checkDelay = Math.min(this.#checkDelay * 1.5, CHECK_AGAIN_MAX_MS);
      this.#checkAgainLater();
    }, this.#checkDelay);
  }

  /** Chooses a file the reader just added, unless that would replace what they chose since. */
  #choose(asset: PickedAsset) {
    const { multiple, maxSelected } = this.#options;
    if (!isAvailable(asset) || this.#selected.has(asset.id)) return;
    if (
      multiple
        ? this.#selected.size >= (maxSelected ?? Number.POSITIVE_INFINITY)
        : this.#selected.size
    )
      return;
    this.#toggle(asset);
  }

  #stopUploads() {
    this.#uploads?.clear();
    this.#uploads = undefined;
    this.#lookedUp.clear();
    this.#chooseWhenReady.clear();
  }

  #addFiles(files: readonly File[]) {
    const uploaderId = this.#permissions?.uploaderId;
    if (!uploaderId || !files.length) return;
    const { projectId, accept, baseUrl, fetch, messages, icons } = this.#options;
    const options = {
      projectId,
      uploaderId,
      getToken: () => this.#api.uploadToken(),
      accept,
      multiple: true,
      baseUrl,
      messages,
      icons,
      element: () => this.#root,
      ...(fetch ? { fetch: fetch as typeof globalThis.fetch } : {}),
    };
    if (this.#uploads && this.#uploadsKey === uploaderId) this.#uploads.setOptions(options);
    else {
      this.#stopUploads();
      this.#uploadsKey = uploaderId;
      const uploads = createUploadController(options);
      this.#uploads = uploads;
      // The project's human check setting, for uploaders that ask for one.
      void uploads.loadTheme().catch(() => {});
      uploads.subscribe(({ items }) => {
        if (uploads !== this.#uploads) return;
        for (const item of items) void this.#listUpload(uploads, item);
        this.#render();
      });
    }
    this.#uploads!.addFiles(files);
  }

  /** Swaps a finished upload for the file it became, when the token can list it. */
  async #listUpload(uploads: UploadController<File>, item: UploadItem) {
    const { key, assetId } = item;
    if (item.stage !== "complete" || !assetId || this.#lookedUp.has(key)) return;
    this.#lookedUp.set(key, "listing");
    const [asset] = await this.#api.get([assetId]).catch(() => []);
    if (this.#destroyed || uploads !== this.#uploads) return;
    if (!asset) {
      this.#lookedUp.set(key, "unlisted");
      this.#render();
      return;
    }
    this.#first = [asset, ...this.#first.filter((other) => other.id !== asset.id)];
    if (asset.status === "checking") this.#chooseWhenReady.add(asset.id);
    uploads.remove(key);
    this.#choose(asset);
    this.#render();
    this.#checkDelay = CHECK_AGAIN_MS;
    this.#checkAgainLater();
  }

  #openPanel(panel: PickerPanel) {
    this.#panel = panel;
    this.#render();
    this.#focus("panel");
    if (panel.kind === "crop") void this.#loadCrop(panel);
  }

  #closePanel(render = true) {
    const panel = this.#panel;
    if (!panel) return;
    if (panel.kind === "crop") panel.crop?.stop();
    this.#panel = undefined;
    if (!render) return;
    this.#render();
    if (!this.#focus(panel.kind)) this.#focusActive();
  }

  #focus(key: string): boolean {
    const element = this.#root.querySelector<HTMLElement>(`[data-cl-focus="${key}"]`);
    element?.focus();
    return Boolean(element);
  }

  async #loadCrop(panel: PickerPanel & { kind: "crop" }) {
    const { asset } = panel;
    const image = isSafeMediaUrl(asset.url) ? await loadCropImage(asset.url) : undefined;
    if (this.#panel !== panel) return;
    if (!image) {
      panel.failed = true;
      this.#render();
      this.#focus("panel");
      return;
    }
    const m = this.#messages;
    const { crop, icons } = this.#options;
    const button = (label: string, variant: string, onClick: () => void) => {
      const element = pageDraw.el("button", { type: "button", "data-cl-button": variant }, [label]);
      element.addEventListener("click", onClick);
      return element;
    };
    panel.crop = createCropPanel({
      image,
      natural: {
        width: asset.width ?? image.naturalWidth,
        height: asset.height ?? image.naturalHeight,
      },
      messages: m,
      icons,
      ...(typeof crop === "object" ? crop : {}),
      actions: [
        button(m.cropCancel!, "outline", () => this.#closePanel()),
        button(m.cropConfirm!, "primary", () => {
          this.#crops.set(asset.id, panel.crop!.crop);
          this.#closePanel();
          this.#options.onSelectionChange?.([...this.selected]);
        }),
      ],
    });
    panel.crop.set(this.#crops.get(asset.id));
    this.#render();
    panel.crop.start();
    panel.crop.focus();
  }

  /** Runs a change from the open panel, which closes once it's made. */
  async #change(panel: PickerPanel, change: () => Promise<void>) {
    if (panel.busy) return;
    panel.busy = true;
    panel.errorCode = undefined;
    this.#render();
    try {
      await change();
    } catch (error) {
      panel.busy = false;
      panel.errorCode = error instanceof PickerApiError ? error.code : "sdk/network-error";
      this.#render();
      return;
    }
    if (this.#destroyed) return;
    if (this.#panel === panel) this.#closePanel();
  }

  #save(panel: PickerPanel & { kind: "edit" }) {
    const { asset } = panel;
    const name = panel.name.trim();
    const altText = panel.altText.trim();
    if (!name) return;
    const changes = {
      ...(name === asset.name ? {} : { name }),
      ...(altText === (asset.altText ?? "") ? {} : { altText }),
    };
    void this.#change(panel, async () => {
      if (Object.keys(changes).length) this.#replace([await this.#api.update(asset.id, changes)]);
    });
  }

  #delete(panel: PickerPanel & { kind: "delete" }) {
    const { id } = panel.asset;
    void this.#change(panel, async () => {
      await this.#api.delete(id);
      this.#items = this.#items.filter((asset) => asset.id !== id);
      this.#first = this.#first.filter((asset) => asset.id !== id);
      this.#crops.delete(id);
      if (this.#selected.delete(id)) this.#options.onSelectionChange?.([...this.selected]);
    });
  }

  #fileIconNode(asset: PickedAsset): SVGSVGElement | Markup {
    const info = getFileIcon({ name: asset.name, type: asset.mimeType });
    if (ServerRoot.is(this.#root)) return fileIconMarkup(info, THUMB_SIZE, this.#options.icons);
    const sig = `${info.family}:${info.extension}:${this.#iconsSig}`;
    const cached = this.#fileIcons.get(asset.id);
    if (cached && cached.sig === sig) return cached.node;
    const node = createFileIconSvg(info, THUMB_SIZE, this.#options.icons);
    this.#fileIcons.set(asset.id, { sig, node });
    return node;
  }

  #render() {
    if (this.#destroyed) return;
    const doc = this.#root.ownerDocument;
    const gridBefore = this.#gridElement();
    const hadGridFocus = Boolean(gridBefore?.contains(doc.activeElement));

    render(this.#template(), this.#root, { renderBefore: this.#renderBefore });

    if (hadGridFocus) this.#focusActive();
  }

  /** Everything a file's change needs, in place of the files so it's never far from its buttons. */
  #panelTemplate(panel: PickerPanel): TemplateResult {
    const m = this.#messages;
    const { asset, busy, errorCode } = panel;
    const { icons } = this.#options;
    const onKeydown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || panel.busy) return;
      // Closes this, not the dialog the picker may be in.
      event.preventDefault();
      event.stopPropagation();
      this.#closePanel();
    };
    if (panel.kind === "crop") {
      return html`<div data-cl-part="picker-panel" tabindex="-1" data-cl-focus="panel" @keydown=${onKeydown}>${
        panel.crop
          ? panel.crop.element
          : html`
              <p data-cl-part="picker-status" role="status">${
                panel.failed ? m.cropFailed : loadingTemplate(m.pickerLoading!, icons)
              }</p>
              <div data-cl-part="picker-footer">${buttonTemplate({
                label: m.cropCancel!,
                onClick: () => this.#closePanel(),
              })}</div>
            `
      }</div>`;
    }
    const error = errorTemplate({
      part: "picker-error",
      message: errorCode ? m[errorCode] || m.pickerChangeFailed : undefined,
    });
    const preview =
      asset.previewUrl && isSafeMediaUrl(asset.previewUrl)
        ? html`<img data-cl-part="picker-preview" src=${asset.previewUrl} alt=${asset.altText ?? ""} />`
        : nothing;
    const cancel = buttonTemplate({
      label: m.pickerCancel!,
      disabled: busy,
      onClick: () => this.#closePanel(),
    });
    if (panel.kind === "delete") {
      return html`
        <div
          data-cl-part="picker-panel"
          role="alertdialog"
          aria-labelledby="${this.#id}-title"
          aria-describedby="${this.#id}-body"
          tabindex="-1"
          data-cl-focus="panel"
          @keydown=${onKeydown}
        >
          ${preview}
          <p data-cl-part="picker-title" id="${this.#id}-title" dir="auto">${formatMessage(
            m.pickerDeleteTitle!,
            { name: asset.name },
          )}</p>
          <p data-cl-part="picker-body" id="${this.#id}-body">${m.pickerDeleteBody}</p>
          ${error}
          <div data-cl-part="picker-footer">
            ${cancel}
            <button
              type="button"
              data-cl-button="outline"
              data-cl-tone="danger"
              aria-busy=${busy ? "true" : nothing}
              @click=${() => this.#delete(panel)}
            >${m.pickerDelete}</button>
          </div>
        </div>
      `;
    }
    return html`
      <form
        data-cl-part="picker-panel"
        aria-label=${m.pickerEdit}
        @keydown=${onKeydown}
        @submit=${(event: SubmitEvent) => {
          event.preventDefault();
          event.stopPropagation();
          this.#save(panel);
        }}
      >
        ${preview}
        <label data-cl-part="picker-field">
          <span>${m.pickerFileName}</span>
          <input
            type="text"
            data-cl-part="picker-input"
            autocomplete="off"
            required
            data-cl-focus="panel"
            .value=${live(panel.name)}
            ?readonly=${busy}
            @input=${(event: InputEvent) => {
              panel.name = (event.currentTarget as HTMLInputElement).value;
            }}
          />
        </label>
        <label data-cl-part="picker-field" ?hidden=${asset.kind !== "image"}>
          <span>${m.pickerAltText}</span>
          <textarea
            data-cl-part="picker-input"
            rows="3"
            .value=${live(panel.altText)}
            ?readonly=${busy}
            @input=${(event: InputEvent) => {
              panel.altText = (event.currentTarget as HTMLTextAreaElement).value;
            }}
          ></textarea>
        </label>
        ${error}
        <div data-cl-part="picker-footer">
          ${cancel}
          ${buttonTemplate({ label: m.pickerSave!, variant: "primary", type: "submit", busy, icons })}
        </div>
      </form>
    `;
  }

  /** The button that adds files, when the token allows it. */
  #addTemplate(): TemplateResult | typeof nothing {
    if (!this.#permissions?.uploaderId) return nothing;
    return html`
      <input
        type="file"
        hidden
        multiple
        accept=${toInputAccept(this.#options.accept) || nothing}
        @change=${(event: Event) => {
          const input = event.currentTarget as HTMLInputElement;
          this.#addFiles([...(input.files ?? [])]);
          input.value = "";
        }}
      />
      <button
        type="button"
        data-cl-button="outline"
        data-cl-part="picker-add"
        @click=${(event: Event) =>
          ((event.currentTarget as HTMLElement).previousElementSibling as HTMLInputElement).click()}
      >${iconTemplate("add", this.#options.icons)}${this.#messages.pickerAdd}</button>
    `;
  }

  /** Files on their way, until they can be listed. */
  #uploadsTemplate(): TemplateResult | typeof nothing {
    const uploads = this.#uploads;
    const items = uploads?.getSnapshot().items ?? [];
    if (!uploads || !items.length) return nothing;
    const m = this.#messages;
    const { icons } = this.#options;
    return html`<ul data-cl-part="picker-uploads" aria-label=${m.uploading}>${repeat(
      items,
      (item) => item.key,
      (item) => {
        const view = describeUploadItem(item, m, icons);
        const unlisted =
          this.#lookedUp.get(item.key) === "unlisted" &&
          view.outcome !== "rejected" &&
          item.status !== "pending";
        return html`
          <li data-cl-part="picker-upload" data-cl-outcome=${view.outcome ?? nothing}>
            ${
              item.previewUrl && view.outcome !== "rejected"
                ? html`<img data-cl-part="picker-upload-thumb" src=${item.previewUrl} alt="" />`
                : html`<span data-cl-part="picker-upload-thumb" aria-hidden="true">${iconTemplate(
                    "upload",
                    icons,
                  )}</span>`
            }
            <div data-cl-part="picker-upload-body">
              <span data-cl-part="picker-name" dir="auto">${item.file.name}</span>
              <span data-cl-part="picker-upload-message" role="status">${
                unlisted ? m.pickerUploadNotListed : view.message
              }</span>
              ${
                view.progressPercent === undefined
                  ? nothing
                  : html`<progress
                      max="100"
                      value=${view.progressPercent}
                      aria-label=${view.progressLabel}
                    ></progress>`
              }
            </div>
            ${
              view.canRetry
                ? buttonTemplate({
                    label: m.retry,
                    small: true,
                    onClick: () => {
                      this.#lookedUp.delete(item.key);
                      uploads.retry(item.key);
                    },
                  })
                : nothing
            }
            <button
              type="button"
              data-cl-button="icon"
              aria-label=${view.removeLabel}
              @click=${() => (view.busy ? uploads.cancel(item.key) : uploads.remove(item.key))}
            >${iconTemplate("remove", icons)}</button>
          </li>
        `;
      },
    )}</ul>`;
  }

  /** What can be done with the one chosen file. */
  #actionsTemplate(): TemplateResult | typeof nothing {
    const [asset, another] = this.#selected.values();
    if (!asset || another) return nothing;
    const m = this.#messages;
    const permissions = this.#permissions;
    const canCropAsset =
      this.#options.crop && isAvailable(asset) && canCrop({ type: asset.mimeType });
    const action = (kind: PickerPanel["kind"], label: string, open: () => void) =>
      buttonTemplate({ label, focusKey: kind, onClick: open });
    return html`${
      canCropAsset
        ? action("crop", m.pickerCrop!, () => this.#openPanel({ kind: "crop", asset }))
        : nothing
    }${
      permissions?.update
        ? action("edit", m.pickerEdit!, () =>
            this.#openPanel({
              kind: "edit",
              asset,
              name: asset.name,
              altText: asset.altText ?? "",
            }),
          )
        : nothing
    }${
      permissions?.delete
        ? action("delete", m.pickerDelete!, () => this.#openPanel({ kind: "delete", asset }))
        : nothing
    }`;
  }

  /** Something about a file that its picture doesn't show. */
  #tagTemplate(asset: PickedAsset): TemplateResult | typeof nothing {
    const m = this.#messages;
    const text =
      asset.status === "checking"
        ? m.checking
        : asset.status === "unavailable"
          ? m.unavailable
          : this.#selected.has(asset.id) && this.#crops.has(asset.id)
            ? m.pickerCropped
            : "";
    return text ? html`<span data-cl-part="picker-tag">${text}</span>` : nothing;
  }

  #onDrag(event: DragEvent) {
    if (!this.#permissions?.uploaderId || this.#panel) return;
    if (!event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    const over =
      event.type === "dragover" ||
      (event.type === "dragleave" && this.#root.contains(event.relatedTarget as Node | null));
    if (event.type === "drop") this.#addFiles([...event.dataTransfer.files]);
    if (over === this.#dragging) return;
    this.#dragging = over;
    this.#render();
  }

  #template(): TemplateResult {
    if (this.#panel) return this.#panelTemplate(this.#panel);
    const items = this.#visible;
    if (!this.#active || !items.some((item) => item.id === this.#active)) {
      this.#active = items.find((item) => this.#selected.has(item.id))?.id ?? items[0]?.id;
    }

    const m = this.#messages;
    const crumbs = [{ id: this.#rootFolderId ?? null, name: m.pickerAllFiles }, ...this.#trail];
    const error = this.#errorCode;
    const empty =
      !this.#loading &&
      !error &&
      items.length === 0 &&
      (Boolean(this.#search) || Boolean(this.#options.accept) || this.#folders.length === 0);
    const statusText = this.#loading
      ? m.pickerLoading
      : error
        ? m[error] || m.pickerFailed
        : empty
          ? this.#search
            ? m.pickerNoMatches
            : m.pickerEmpty
          : "";
    // With nothing listed, the status stands in for the files.
    const tone: NoticeTone | undefined =
      items.length || !statusText
        ? undefined
        : this.#loading
          ? "loading"
          : error
            ? "error"
            : "empty";
    const currentFolder = this.#trail.at(-1);
    const searchPlaceholder = currentFolder
      ? formatMessage(m.pickerSearchFolder ?? "Search in {folder}", { folder: currentFolder.name })
      : m.pickerSearch;
    const count = this.#selected.size;
    const countText = count ? formatMessage(m.pickerSelectedCount, { count: String(count) }) : "";

    return html`
      <div
        data-cl-part="picker-browse"
        data-cl-dragging=${this.#dragging ? "" : nothing}
        @dragover=${(event: DragEvent) => this.#onDrag(event)}
        @dragleave=${(event: DragEvent) => this.#onDrag(event)}
        @drop=${(event: DragEvent) => this.#onDrag(event)}
      >
      <div data-cl-part="picker-toolbar">
        <input
          type="search"
          data-cl-part="picker-search"
          autocomplete="off"
          aria-label=${m.pickerSearch}
          placeholder=${searchPlaceholder}
          .value=${live(this.#searchInputValue)}
          @input=${(event: InputEvent) => {
            const input = event.currentTarget as HTMLInputElement;
            this.#searchInputValue = input.value;
            clearTimeout(this.#searchTimer);
            this.#searchTimer = setTimeout(() => {
              this.#search = this.#searchInputValue.trim();
              void this.#load();
            }, SEARCH_DELAY_MS);
          }}
        />
        ${this.#addTemplate()}
      </div>
      ${this.#uploadsTemplate()}
      <nav data-cl-part="picker-path" aria-label=${m.pickerPath}>
        <ol>
          ${crumbs.map((crumb, index) => {
            const current = index === crumbs.length - 1 && !this.#search;
            return html`
              <li>
                <button
                  type="button"
                  data-cl-part="picker-crumb"
                  aria-current=${current ? "location" : nothing}
                  @click=${() => this.#openTrail(this.#trail.slice(0, index), "crumb")}
                >${crumb.name}</button>
              </li>
            `;
          })}
        </ol>
      </nav>
      <ul
        data-cl-part="picker-folders"
        aria-label=${m.pickerFolders}
        ?hidden=${this.#folders.length === 0}
      >
        ${repeat(
          this.#folders,
          (folder) => folder.id,
          (folder) => html`
            <li>
              <button
                type="button"
                data-cl-part="picker-folder"
                @click=${() => this.#openTrail([...this.#trail, folder], "folder")}
              >${iconTemplate("folder", this.#options.icons)}<span>${folder.name}</span></button>
            </li>
          `,
        )}
      </ul>
      <div
        role="listbox"
        data-cl-part="picker-grid"
        id="${this.#id}-grid"
        aria-label=${m.pickerFiles}
        aria-orientation="horizontal"
        aria-multiselectable=${this.#options.multiple ? "true" : nothing}
        aria-busy=${String(this.#loading)}
        ?hidden=${items.length === 0}
        @keydown=${(event: KeyboardEvent) => this.#onGridKey(event)}
      >
        ${repeat(
          items,
          (asset) => asset.id,
          (asset) => {
            const selected = this.#selected.has(asset.id);
            const safePreview =
              asset.previewUrl && isSafeMediaUrl(asset.previewUrl) ? asset.previewUrl : undefined;
            return html`
              <div
                role="option"
                id="${this.#id}-${asset.id}"
                data-cl-part="picker-item"
                aria-selected=${String(selected)}
                data-cl-state=${asset.status && !isAvailable(asset) ? asset.status : nothing}
                tabindex=${asset.id === this.#active ? 0 : -1}
                data-cl-asset-id=${asset.id}
                @click=${() => this.#toggle(asset)}
                @dblclick=${() => {
                  if (!this.#selected.has(asset.id)) this.#toggle(asset);
                  this.#select();
                }}
              >${
                safePreview
                  ? html`<img
                    data-cl-part="picker-thumb"
                    src=${safePreview}
                    alt=""
                    loading="lazy"
                    decoding="async"
                  />`
                  : html`<span
                    data-cl-part="picker-thumb"
                    data-cl-kind="file"
                    aria-hidden="true"
                  >${this.#fileIconNode(asset)}</span>`
              }<span
                  data-cl-part="picker-check"
                  aria-hidden="true"
                >${iconTemplate("check", this.#options.icons)}</span><span
                  data-cl-part="picker-name"
                  title=${asset.name}
                  dir="auto"
                >${asset.name}</span>${this.#tagTemplate(asset)}</div>
            `;
          },
        )}
      </div>
      <div data-cl-part="picker-more" data-cl-notice=${tone ?? nothing}>
        <p data-cl-part="picker-status" role="status" data-cl-state=${error ? "error" : nothing} ?hidden=${!statusText}>${
          this.#loading ? loadingTemplate(statusText, this.#options.icons) : statusText
        }</p>
        ${
          !statusText && this.#announcement
            ? html`<span data-cl-part="sr" aria-live="polite">${this.#announcement}</span>`
            : nothing
        }
        <button
          type="button"
          data-cl-button="outline"
          ?hidden=${!error}
          @click=${() => void this.#load()}
        >${m.retry}</button>
        <button
          type="button"
          data-cl-button="outline"
          data-cl-part="picker-more-button"
          ?hidden=${this.#loading || Boolean(error) || !this.#cursor}
          @click=${() => void this.#load(true)}
        >${m.pickerLoadMore}</button>
      </div>
      <div data-cl-part="picker-footer">
        <span data-cl-part="picker-count" aria-live="polite">${countText}</span>
        ${this.#actionsTemplate()}
        <button
          type="button"
          data-cl-button="outline"
          ?hidden=${!this.#options.onCancel}
          @click=${() => this.#options.onCancel?.()}
        >${m.pickerCancel}</button>
        <button
          type="button"
          data-cl-button="primary"
          ?hidden=${!this.#options.onSelect}
          ?disabled=${!this.#canSelect}
          @click=${() => this.#select()}
        >${m.pickerSelect}</button>
      </div>
      </div>
    `;
  }

  #focusActive() {
    if (!this.#active) return;
    this.#gridElement()
      ?.querySelector<HTMLElement>(`[data-cl-asset-id="${CSS.escape(this.#active)}"]`)
      ?.focus();
  }

  /** How many options sit in a row of the grid, from computed tracks or laid-out rows. */
  #columns() {
    const grid = this.#gridElement();
    if (!grid) return 1;
    if (typeof getComputedStyle === "function") {
      const tracks = getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/);
      if (tracks.length > 0 && tracks.every((track) => track.endsWith("px"))) return tracks.length;
    }
    const options = [...grid.children] as HTMLElement[];
    const top = options[0]?.offsetTop;
    const columns = options.findIndex((option) => option.offsetTop !== top);
    return columns > 0 ? columns : Math.max(1, options.length);
  }

  #onGridKey(event: KeyboardEvent) {
    const grid = this.#gridElement();
    if (!grid) return;
    const items = this.#visible;
    const index = items.findIndex((item) => item.id === this.#active);
    if (index < 0) return;
    const columns = this.#columns();
    const last = items.length - 1;
    const rtl =
      typeof getComputedStyle === "function" && getComputedStyle(grid).direction === "rtl";
    const stepH = rtl ? -1 : 1;
    const moves: Record<string, number> = {
      ArrowRight: index + stepH,
      ArrowLeft: index - stepH,
      // A layout with one row (or none measured) moves up and down one at a time.
      ArrowDown: index + (columns >= items.length ? 1 : columns),
      ArrowUp: index - (columns >= items.length ? 1 : columns),
      Home: 0,
      End: last,
    };
    if (event.key in moves) {
      event.preventDefault();
      const previousActive = this.#active;
      const next = Math.min(last, Math.max(0, moves[event.key]!));
      this.#active = items[next]!.id;
      if (previousActive && previousActive !== this.#active) {
        grid
          .querySelector<HTMLElement>(`[data-cl-asset-id="${CSS.escape(previousActive)}"]`)
          ?.setAttribute("tabindex", "-1");
      }
      const nextOption = grid.querySelector<HTMLElement>(
        `[data-cl-asset-id="${CSS.escape(this.#active)}"]`,
      );
      nextOption?.setAttribute("tabindex", "0");
      nextOption?.focus();
    } else if (event.key === " ") {
      event.preventDefault();
      this.#toggle(items[index]!);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (!this.#selected.has(items[index]!.id)) this.#toggle(items[index]!);
      this.#select();
    }
  }
}

/** Mounts the media picker into `root`, which it owns until `destroy`. */
export const createMediaPicker = (root: HTMLElement, options: MediaPickerOptions): MediaPicker =>
  new Picker(root, options);

/** The picker's first page, or that it's loading, until it mounts. */
export const pickerPreviewHtml = (options: Partial<MediaPickerOptions>): string =>
  new Picker(ServerRoot.element(), options as MediaPickerOptions).html();
