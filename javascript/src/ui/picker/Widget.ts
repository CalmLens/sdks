// The media picker, framework-free so `<calmlens-media-picker>` and the React, Vue and Svelte
// components mount the same one: a project's folders and assets, a search box, and a grid to choose
// one asset or several from, which returns each one's ID and URL. The client token decides what else
// it offers: adding files, renaming and describing them, and deleting them.

import { html, nothing, render, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { repeat } from "lit-html/directives/repeat.js";
import { canCrop } from "../BrowserCrop";
import { clearClassNames, syncClassNames, type WidgetClassNames } from "../ClassNames";
import type { ImageCrop } from "../cropper/CropArea";
import { type CropPanel, createCropPanel, loadCropImage } from "../cropper/Panel";
import { pageDraw } from "../Dom";
import { renderWidgetCrashFallback } from "../ErrorFallback";
import { toInputAccept } from "../FileAccept";
import { createFileIconSvg, fileIconMarkup, getFileIcon } from "../FileIcons";
import type { WidgetIcons } from "../Icons";
import {
  clearLocaleAttributes,
  type LocaleInput,
  resolveLocaleMessages,
  syncLocaleAttributes,
} from "../Locale";
import {
  type CalmLensMessages,
  describeUploadItem,
  formatMessage,
  resolveMessages,
} from "../Messages";
import { type PiecesPreview, ServerRoot } from "../MountedWidget";
import type { NoticeTone } from "../Notice";
import { type PieceLayout, partSelector } from "../Pieces";
import { isSafeMediaUrl } from "../SafeUrl";
import { type Markup, templateHtml } from "../ServerHtml";
import { applySiteTheme, type SiteTheme } from "../SiteTheme";
import type { CropOptions, UploadSnapshot } from "../UploadController";
import { computeVirtualGridRange } from "../VirtualWindow";
import { buttonTemplate, errorTemplate, iconTemplate, loadingTemplate } from "../WidgetTemplates";
import {
  type PickedAsset,
  PickerApiError,
  type PickerFetch,
  type PickerFolder,
  type PickerPage,
  type PickerPermissions,
  type PickerTokenSource,
} from "./Api";
import { type PickerSource, SourceList } from "./Source";

export interface MediaPickerOptions {
  /** The project's ID, `proj_…`, whose assets are listed. Not needed when your app lists every source itself. */
  projectId?: string;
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
  /**
   * Several places to choose from, listed one after another: folders, each with its own token if you
   * like, and files your app lists itself. `folderId` and `accept` are then each source's own.
   */
  sources?: readonly PickerSource[];
  /** Assets chosen to begin with, such as the ones your app saved, with their crops. */
  defaultSelected?: readonly { id: string; crop?: ImageCrop | null }[];
  /** The API's base URL, for local development. */
  baseUrl?: string;
  messages?: Partial<CalmLensMessages>;
  icons?: WidgetIcons;
  classNames?: WidgetClassNames;
  locale?: LocaleInput;
  /** Called if rendering throws an unexpected error (crash isolation). */
  onError?: (error: unknown) => void;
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
  /** Window large asset grids to keep DOM size bounded. Defaults to `true` (`threshold: 80`). */
  virtualize?: boolean | { threshold?: number; estimatedRowHeight?: number; overscan?: number };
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
  "sources",
  "defaultSelected",
  "baseUrl",
  "messages",
  "icons",
  "classNames",
  "locale",
  "virtualize",
  "onError",
  "theme",
  "onSelect",
  "onCancel",
  "onSelectionChange",
  "fetch",
] as const satisfies readonly (keyof MediaPickerOptions)[];

/** One of the picker's sources, as it stands. */
export interface PickerSourceState {
  id: string;
  label?: string;
  /** Its files, with the ones just added first. */
  assets: readonly PickedAsset[];
  folders: readonly PickerFolder[];
  /** The folders opened to get here, or none at the top. */
  trail: readonly PickerFolder[];
  loading: boolean;
  /** Why it couldn't be listed. */
  errorCode?: string;
  hasMore: boolean;
  /** What its token allows, once there is one. */
  permissions?: PickerPermissions;
  uploads: UploadSnapshot<File>["items"];
}

/** What the picker shows, for a layout of your own. */
export interface MediaPickerState {
  sources: readonly PickerSourceState[];
  selected: readonly PickedAsset[];
  search: string;
  /** The file being cropped, edited or deleted, which the panel shows. */
  panel?: { kind: "crop" | "edit" | "delete"; asset: PickedAsset };
  /** Whether everything chosen can be used, so `select` does something. */
  canSelect: boolean;
}

export interface MediaPicker {
  /** Shows the latest options; the list loads again only when the project, token source or filter changed. */
  update(options: MediaPickerOptions): void;
  /** The chosen assets. */
  readonly selected: readonly PickedAsset[];
  /** Clears the choice. */
  clearSelection(): void;
  /** What it shows now: the same object until something changes. */
  readonly state: MediaPickerState;
  /** Chooses a file, or no longer. */
  toggle(asset: PickedAsset): void;
  /** Calls `onSelect` with the chosen files. */
  select(): void;
  /** Puts text in the search box, and searches every source for it. */
  setSearch(text: string): void;
  /** Opens a folder a source lists, or with none, goes back to its top. */
  openFolder(folder?: PickerFolder, sourceId?: string): void;
  loadMore(sourceId?: string): void;
  /** Uploads files, when the source's token allows it. */
  addFiles(files: readonly File[], sourceId?: string): void;
  /** Keeps part of an image, or with none, all of it. */
  setCrop(assetId: string, crop?: ImageCrop): void;
  /** Changes a file's details. Rejects when they can't be saved. */
  edit(assetId: string, changes: { name?: string; altText?: string }): Promise<void>;
  /** Deletes a file. Rejects when it can't be. */
  remove(assetId: string): Promise<void>;
  /** Shows the panel that crops, edits or deletes a file, or with nothing, closes it. */
  openPanel(kind?: "crop" | "edit" | "delete", asset?: PickedAsset): void;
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

const isAvailable = (asset: PickedAsset) => !asset.status || asset.status === "available";

/** What takes the place of the files while one of them is changed. */
type PickerPanel = { asset: PickedAsset; busy?: boolean; errorCode?: string } & (
  | { kind: "crop"; crop?: CropPanel; failed?: boolean }
  | { kind: "edit"; name: string; altText: string }
  | { kind: "delete" }
);

/** Which file a piece draws, and the source it's listed in. */
interface ItemKey {
  asset: PickedAsset;
  source?: string;
}

/** The sources the options ask for: with none, the one the picker's own options describe. */
const sourcesOf = (options: MediaPickerOptions): readonly PickerSource[] => {
  const { token, getToken, tokenUrl, accept, folderId, sources } = options;
  if (!sources) return [{ id: "", token, getToken, tokenUrl, accept, folderId }];
  return sources.map((source) => ({
    ...(source.token || source.getToken || source.tokenUrl ? {} : { token, getToken, tokenUrl }),
    accept,
    ...source,
  }));
};

let nextPickerId = 0;

class Picker implements MediaPicker {
  readonly #root: HTMLElement;
  readonly #renderBefore!: Comment;
  /** Where the app laid the picker's parts out, unless it uses the picker's own layout. */
  readonly #layout: PieceLayout | undefined;
  #options: MediaPickerOptions;
  #themeKey: string;
  #iconsSig: string;
  #messages: CalmLensMessages;
  readonly #id: string;

  #lists: SourceList[] = [];
  #search = "";
  #searchInputValue = "";
  #selected = new Map<string, PickedAsset>();
  /** The source each chosen file came from, which can change it. */
  readonly #origins = new Map<string, SourceList>();
  readonly #crops = new Map<string, ImageCrop>();
  #panel: PickerPanel | undefined;
  #dragging = false;
  #searchTimer: ReturnType<typeof setTimeout> | undefined;
  #scrollOffset = 0;
  #viewportSize = 0;
  #measuredColumns = 4;
  #lastRangeKey = new Map<string, string>();
  #destroyed = false;
  #state: MediaPickerState | undefined;
  readonly #fileIcons = new Map<string, { sig: string; node: SVGSVGElement }>();

  constructor(root: HTMLElement, options: MediaPickerOptions, layout?: PieceLayout) {
    this.#root = root;
    this.#options = options;
    this.#layout = layout;
    this.#messages = resolveMessages(
      resolveLocaleMessages("uploader", options.locale, options.messages),
    );
    this.#themeKey = JSON.stringify(options.theme ?? null);
    this.#iconsSig = JSON.stringify(options.icons ?? null);
    const { initialPage } = options;
    this.#lists = sourcesOf(options).map(
      (source, index) => new SourceList(this.#host, source, index ? undefined : initialPage),
    );
    const server = ServerRoot.is(root);
    this.#id = `calmlens-picker-${server ? "server" : ++nextPickerId}`;
    if (server) {
      this.#lists.forEach((list, index) => {
        list.loading = !list.given && (index > 0 || !initialPage);
      });
      return;
    }

    root.setAttribute("data-cl-widget", "picker");
    if (!layout) {
      // Render before a per-instance marker so destroy() + remount on the same element gets a fresh lit-html part.
      this.#renderBefore = root.ownerDocument.createComment("");
      root.replaceChildren(this.#renderBefore);
    }
    this.#applyTheme();
    layout?.use((name, key) => this.piece(name, key));
    this.#lists.forEach((list, index) => {
      if (index || !initialPage) {
        void list.load();
        return;
      }
      this.#render();
      // What the token allows isn't known until there is one.
      if (!list.source.token)
        void list.ready().then(
          () => this.#render(),
          () => {},
        );
    });
    void this.#loadDefaultSelected();
  }

  get #host() {
    const picker = this;
    return {
      root: this.#root,
      get options() {
        return picker.#options;
      },
      get messages() {
        return picker.#messages;
      },
      get search() {
        return picker.#search;
      },
      changed: () => this.#render(),
      replace: (assets: readonly PickedAsset[]) => this.#replace(assets),
      choose: (asset: PickedAsset) => this.#choose(asset),
    };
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

  get state(): MediaPickerState {
    this.#state ??= {
      sources: this.#lists.map((list) => ({
        id: list.id,
        label: list.source.label,
        assets: [...list.visible],
        folders: list.folders,
        trail: list.trail,
        loading: list.loading,
        errorCode: list.errorCode,
        hasMore: Boolean(list.cursor),
        permissions: this.#permissionsOf(list),
        uploads: list.uploads?.getSnapshot().items ?? [],
      })),
      selected: this.selected,
      search: this.#searchInputValue,
      panel: this.#panel && { kind: this.#panel.kind, asset: this.#panel.asset },
      canSelect: this.#canSelect,
    };
    return this.#state;
  }

  /** What a source's token allows, on a page: a server draws the picker before anything is allowed. */
  #permissionsOf(list: SourceList | undefined): PickerPermissions | undefined {
    return ServerRoot.is(this.#root) ? undefined : list?.permissions;
  }

  #list(id: unknown): SourceList | undefined {
    return typeof id === "string" ? this.#lists.find((list) => list.id === id) : this.#lists[0];
  }

  /** The source that can change a file, which may be another than the one it was chosen from. */
  #ownerOf(id: string): SourceList | undefined {
    const origin = this.#origins.get(id);
    return [...(origin ? [origin] : []), ...this.#lists.filter((list) => list.has(id))].find(
      ({ permissions }) => permissions?.update || permissions?.delete,
    );
  }

  async #loadDefaultSelected() {
    const { defaultSelected = [], multiple } = this.#options;
    const wanted = multiple ? defaultSelected : defaultSelected.slice(0, 1);
    if (!wanted.length) return;
    const lists = this.#lists;
    const ids = wanted.map(({ id }) => id);
    const found = await Promise.all(lists.map((list) => list.find(ids)));
    // The reader may have chosen something else by now.
    if (this.#destroyed || lists !== this.#lists || this.#selected.size) return;
    const first = new Map<SourceList, PickedAsset[]>();
    for (const { id, crop } of wanted) {
      const index = found.findIndex((assets) => assets.some((asset) => asset.id === id));
      const list = lists[index];
      const asset = found[index]?.find((other) => other.id === id);
      if (!list || !asset) continue;
      this.#selected.set(id, asset);
      this.#origins.set(id, list);
      first.set(list, [...(first.get(list) ?? []), asset]);
      if (crop) this.#crops.set(id, crop);
    }
    for (const [list, assets] of first) list.putFirst(assets);
    this.#render();
  }

  update(options: MediaPickerOptions) {
    const previous = this.#options;
    const prevMessages = this.#messages;
    this.#options = options;
    this.#messages = resolveMessages(
      resolveLocaleMessages("uploader", options.locale, options.messages),
    );
    const messagesChanged = !sameRecord(prevMessages, this.#messages);
    const reload: SourceList[] = [];
    let selectionCleared = false;
    let sourcesChanged = false;
    const sources = sourcesOf(options);
    const kept = new Set<SourceList>();
    const lists = sources.map((source) => {
      const list = this.#lists.find(({ id }) => id === source.id);
      if (!list) {
        const added = new SourceList(this.#host, source);
        reload.push(added);
        return added;
      }
      kept.add(list);
      const before = list.source;
      const change = list.update(source);
      if (change) reload.push(list);
      if (change === "other") selectionCleared = this.#forget(list) || selectionCleared;
      sourcesChanged ||= before.label !== source.label || before.items !== source.items;
      if (before.items !== source.items) selectionCleared = this.#recheck(list) || selectionCleared;
      return list;
    });
    for (const list of this.#lists) {
      if (kept.has(list)) continue;
      selectionCleared = this.#forget(list) || selectionCleared;
      list.stop();
    }
    if (lists.length !== this.#lists.length || lists.some((list, at) => list !== this.#lists[at])) {
      this.#lists = lists;
      sourcesChanged = true;
    }
    if (reload.length) clearTimeout(this.#searchTimer);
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
    const visualChanged =
      sourcesChanged ||
      messagesChanged ||
      iconsChanged ||
      selectionCleared ||
      selectionTrimmed ||
      Boolean(options.multiple) !== Boolean(previous.multiple) ||
      Boolean(options.crop) !== Boolean(previous.crop) ||
      Boolean(options.onSelect) !== Boolean(previous.onSelect) ||
      Boolean(options.onCancel) !== Boolean(previous.onCancel);
    for (const list of reload) void list.load();
    if (!reload.length && visualChanged) this.#render();
    if (selectionCleared || selectionTrimmed) {
      this.#options.onSelectionChange?.([...this.selected]);
    }
  }

  /** Takes the latest copy of what was chosen from the app's own list, or lets it go. */
  #recheck(list: SourceList): boolean {
    let any = false;
    for (const [id, chosen] of this.#selected) {
      if (this.#origins.get(id) !== list) continue;
      const asset = list.get(id);
      if (asset === chosen) continue;
      if (asset) this.#selected.set(id, asset);
      else {
        this.#selected.delete(id);
        this.#origins.delete(id);
        this.#crops.delete(id);
      }
      // A file that has been checked, or is gone, changes what `selected` has.
      any ||= !asset || isAvailable(asset) !== isAvailable(chosen);
    }
    return any;
  }

  /** Lets go of what was chosen from a source whose files are other ones now. */
  #forget(list: SourceList): boolean {
    let any = false;
    for (const [id, origin] of this.#origins) {
      if (origin !== list) continue;
      any = this.#selected.delete(id) || any;
      this.#origins.delete(id);
      this.#crops.delete(id);
    }
    if (this.#panel && !this.#selected.has(this.#panel.asset.id)) this.#closePanel(false);
    return any;
  }

  clearSelection() {
    this.#selected.clear();
    this.#crops.clear();
    this.#selectionChanged();
  }

  destroy() {
    this.#destroyed = true;
    clearClassNames(this.#root);
    clearLocaleAttributes(this.#root);
    clearTimeout(this.#searchTimer);
    this.#closePanel(false);
    for (const list of this.#lists) list.stop();
    this.#fileIcons.clear();
    applySiteTheme(this.#root, undefined);
    if (this.#layout) this.#layout.use(undefined);
    else {
      render(nothing, this.#root, { renderBefore: this.#renderBefore });
      this.#root.replaceChildren();
    }
    this.#root.removeAttribute("data-cl-widget");
  }

  #gridOf(list: SourceList): HTMLElement | undefined {
    return [...this.#root.querySelectorAll<HTMLElement>(partSelector("picker-grid"))].find(
      (grid) => (grid.dataset.clSource ?? "") === list.id,
    );
  }

  async #loadMore(list: SourceList, button?: HTMLElement) {
    const doc = this.#root.ownerDocument;
    const focused = Boolean(button && doc.activeElement === button);
    const before = list.visible.length;
    await list.load(true);
    if (this.#destroyed || !focused || list.loading || list.cursor || list.errorCode) return;
    const next = list.visible[before]?.id ?? list.active;
    if (next) {
      list.active = next;
      this.#render();
      this.#focusActive(list);
    } else this.#focusSearch();
  }

  #focusSearch() {
    this.#root.querySelector<HTMLElement>(partSelector("picker-search"))?.focus();
  }

  #openTrail(list: SourceList, trail: PickerFolder[], restoreFocusFrom?: "folder" | "crumb") {
    clearTimeout(this.#searchTimer);
    list.trail = trail;
    const others = this.#search ? this.#lists.filter((other) => other !== list) : [];
    this.#search = "";
    this.#searchInputValue = "";
    for (const other of others) void other.load();
    void list.load().then(() => {
      if (this.#destroyed || restoreFocusFrom !== "folder") return;
      const doc = this.#root.ownerDocument;
      if (doc.activeElement && this.#root.contains(doc.activeElement)) return;
      const path = [...this.#root.querySelectorAll<HTMLElement>(partSelector("picker-path"))].find(
        (nav) => (nav.dataset.clSource ?? "") === list.id,
      );
      const crumb = path?.querySelector<HTMLElement>('[aria-current="location"]');
      if (crumb) crumb.focus();
      else this.#focusSearch();
    });
  }

  toggle(asset: PickedAsset) {
    this.#toggle(
      asset,
      this.#lists.find((list) => list.has(asset.id)),
    );
  }

  #toggle(asset: PickedAsset, list?: SourceList) {
    const { multiple, maxSelected } = this.#options;
    if (this.#selected.has(asset.id)) this.#selected.delete(asset.id);
    else if (!multiple) this.#selected = new Map([[asset.id, asset]]);
    else if (maxSelected === undefined || this.#selected.size < maxSelected)
      this.#selected.set(asset.id, asset);
    else return;
    if (list) {
      list.active = asset.id;
      this.#origins.set(asset.id, list);
    }
    this.#selectionChanged();
  }

  #selectionChanged() {
    this.#render();
    this.#options.onSelectionChange?.([...this.selected]);
  }

  get #canSelect() {
    return this.#selected.size > 0 && [...this.#selected.values()].every(isAvailable);
  }

  select() {
    if (this.#canSelect) this.#options.onSelect?.([...this.selected]);
  }

  setSearch(text: string) {
    this.#searchInputValue = text;
    this.#render();
    this.#searchSoon();
  }

  #searchSoon() {
    clearTimeout(this.#searchTimer);
    this.#searchTimer = setTimeout(() => {
      this.#search = this.#searchInputValue.trim();
      for (const list of this.#lists) void list.load();
    }, SEARCH_DELAY_MS);
  }

  openFolder(folder?: PickerFolder, sourceId?: string) {
    const list = this.#list(sourceId);
    if (!list || list.given) return;
    const at = list.trail.findIndex(({ id }) => id === folder?.id);
    this.#openTrail(
      list,
      !folder ? [] : at < 0 ? [...list.trail, folder] : list.trail.slice(0, at + 1),
    );
  }

  loadMore(sourceId?: string) {
    const list = this.#list(sourceId);
    if (list?.cursor && !list.loading) void this.#loadMore(list);
  }

  addFiles(files: readonly File[], sourceId?: string) {
    const list =
      sourceId === undefined
        ? (this.#lists.find((other) => this.#permissionsOf(other)?.upload) ?? this.#lists[0])
        : this.#list(sourceId);
    list?.addFiles(files);
  }

  setCrop(assetId: string, crop?: ImageCrop) {
    if (crop) this.#crops.set(assetId, crop);
    else this.#crops.delete(assetId);
    this.#selectionChanged();
  }

  /** Uses the latest copy of files already shown or chosen. */
  #replace(assets: readonly PickedAsset[]) {
    const byId = new Map(assets.map((asset) => [asset.id, asset]));
    for (const list of this.#lists) list.replace(byId);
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
    this.toggle(asset);
  }

  openPanel(kind?: PickerPanel["kind"], asset?: PickedAsset) {
    const file = asset ?? this.#onlySelected;
    if (!kind || !file) {
      this.#closePanel();
      return;
    }
    this.#closePanel(false);
    const panel: PickerPanel =
      kind === "edit"
        ? { kind, asset: file, name: file.name, altText: file.altText ?? "" }
        : { kind, asset: file };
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
    if (!this.#focus(panel.kind))
      this.#focusActive(this.#lists.find((list) => list.has(panel.asset.id)));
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
    const name = panel.name.trim();
    if (!name) return;
    void this.#change(panel, () =>
      this.edit(panel.asset.id, { name, altText: panel.altText.trim() }),
    );
  }

  async edit(assetId: string, given: { name?: string; altText?: string }) {
    const list = this.#ownerOf(assetId);
    if (!list)
      throw new PickerApiError("asset/not-found", "The file isn't in a list that can change it");
    const asset = this.#selected.get(assetId) ?? list.visible.find((other) => other.id === assetId);
    const { name, altText } = given;
    const changes = {
      ...(name === undefined || name === asset?.name ? {} : { name }),
      ...(altText === undefined || altText === (asset?.altText ?? "") ? {} : { altText }),
    };
    if (Object.keys(changes).length) this.#replace([await list.change(assetId, changes)]);
  }

  async remove(assetId: string) {
    const list = this.#ownerOf(assetId);
    if (!list)
      throw new PickerApiError("asset/not-found", "The file isn't in a list that can change it");
    await list.delete(assetId);
    if (this.#destroyed) return;
    this.#crops.delete(assetId);
    this.#origins.delete(assetId);
    const chosen = this.#selected.delete(assetId);
    this.#render();
    if (chosen) this.#options.onSelectionChange?.([...this.selected]);
  }

  /** Each list has its own, as an element is only ever in one place. */
  #fileIconNode(list: SourceList, asset: PickedAsset): SVGSVGElement | Markup {
    const info = getFileIcon({ name: asset.name, type: asset.mimeType });
    if (ServerRoot.is(this.#root)) return fileIconMarkup(info, THUMB_SIZE, this.#options.icons);
    const sig = `${info.family}:${info.extension}:${this.#iconsSig}`;
    const key = `${list.id} ${asset.id}`;
    const cached = this.#fileIcons.get(key);
    if (cached && cached.sig === sig) return cached.node;
    const node = createFileIconSvg(info, THUMB_SIZE, this.#options.icons);
    this.#fileIcons.set(key, { sig, node });
    return node;
  }

  #render() {
    if (this.#destroyed) return;
    this.#state = undefined;
    // Not until the constructor has made every list.
    if (!this.#lists.length && this.#options.sources?.length) return;
    this.#settleActive();
    const { activeElement } = this.#root.ownerDocument;
    const focused = this.#lists.find((list) => this.#gridOf(list)?.contains(activeElement));

    try {
      if (this.#layout) this.#layout.render();
      else render(this.#template(), this.#root, { renderBefore: this.#renderBefore });
      syncLocaleAttributes(this.#root, this.#options.locale);
      syncClassNames(this.#root, this.#options.classNames);
      if (focused) this.#focusActive(focused);
    } catch (error) {
      renderWidgetCrashFallback(this.#root, error, this.#options.onError);
    }
  }

  /** Keeps one option of each source in the tab order. */
  #settleActive() {
    for (const list of this.#lists) {
      const items = list.visible;
      if (list.active && items.some((item) => item.id === list.active)) continue;
      list.active = items.find((item) => this.#selected.has(item.id))?.id ?? items[0]?.id;
    }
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
              @click=${() => void this.#change(panel, () => this.remove(asset.id))}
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

  /** Part of the picker, for a layout of the app's own. */
  piece(name: string, key?: unknown): TemplateResult | typeof nothing {
    switch (name) {
      case "browse":
        return this.#browseTemplate(nothing);
      case "search":
        return this.#searchTemplate();
      case "select":
        return this.#selectTemplate();
      case "cancel":
        return this.#cancelTemplate();
      case "count":
        return this.#countTemplate();
      case "crop":
      case "edit":
      case "delete":
        return this.#actionTemplate(name);
      case "panel":
        return this.#panel
          ? html`<div data-cl-part="picker-panel-place">${this.#panelTemplate(this.#panel)}</div>`
          : nothing;
      case "item":
      case "item-image":
      case "item-name":
      case "item-status": {
        const { asset, source } = key as ItemKey;
        const list = this.#list(source);
        if (!list) return nothing;
        if (name === "item") return this.#itemTemplate(list, asset);
        if (name === "item-image") return this.#thumbTemplate(list, asset);
        return name === "item-name" ? this.#nameTemplate(asset) : this.#tagTemplate(asset);
      }
    }
    const list = this.#list(key);
    if (!list) return nothing;
    switch (name) {
      case "upload":
        return this.#permissionsOf(list)?.upload
          ? this.#addTemplate(() => this.#openFiles(list))
          : nothing;
      case "uploads":
        return this.#uploadsTemplate(list);
      case "path":
        return list.given ? nothing : this.#pathTemplate(list);
      case "folders":
        return this.#foldersTemplate(list);
      case "grid":
        return this.#gridTemplate(list);
      case "status":
        return this.#moreTemplate(list);
      default:
        return nothing;
    }
  }

  /** Opens the browser's own file picker for a source. */
  #openFiles(list: SourceList) {
    const input = this.#root.ownerDocument.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.accept = toInputAccept(list.source.accept) ?? "";
    input.addEventListener("change", () => list.addFiles([...(input.files ?? [])]));
    input.click();
  }

  #addTemplate(open: (event: Event) => void): TemplateResult {
    return html`<button
      type="button"
      data-cl-button="outline"
      data-cl-part="picker-add"
      @click=${open}
    >${iconTemplate("add", this.#options.icons)}${this.#messages.pickerAdd}</button>`;
  }

  /** The button that adds files, with its input, when the token allows it. */
  #addFilesTemplate(list: SourceList): TemplateResult | typeof nothing {
    if (!this.#permissionsOf(list)?.upload) return nothing;
    return html`
      <input
        type="file"
        hidden
        multiple
        accept=${toInputAccept(list.source.accept) || nothing}
        @change=${(event: Event) => {
          const input = event.currentTarget as HTMLInputElement;
          list.addFiles([...(input.files ?? [])]);
          input.value = "";
        }}
      />
      ${this.#addTemplate((event) =>
        ((event.currentTarget as HTMLElement).previousElementSibling as HTMLInputElement).click(),
      )}
    `;
  }

  /** Files on their way, until they can be listed. */
  #uploadsTemplate(list: SourceList): TemplateResult | typeof nothing {
    const { uploads } = list;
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
          list.isUnlisted(item.key) && view.outcome !== "rejected" && item.status !== "pending";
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
                    onClick: () => list.retryUpload(item.key),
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

  get #onlySelected(): PickedAsset | undefined {
    const [asset, another] = this.#selected.values();
    return another ? undefined : asset;
  }

  /** A button for something that can be done with the one chosen file. */
  #actionTemplate(kind: PickerPanel["kind"]): TemplateResult | typeof nothing {
    const asset = this.#onlySelected;
    if (!asset) return nothing;
    const m = this.#messages;
    const permissions = this.#permissionsOf(this.#ownerOf(asset.id));
    const { allowed, label } = {
      crop: {
        allowed: this.#options.crop && isAvailable(asset) && canCrop({ type: asset.mimeType }),
        label: m.pickerCrop!,
      },
      edit: { allowed: permissions?.update, label: m.pickerEdit! },
      delete: { allowed: permissions?.delete, label: m.pickerDelete! },
    }[kind];
    return allowed
      ? buttonTemplate({ label, focusKey: kind, onClick: () => this.openPanel(kind, asset) })
      : nothing;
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
    const list = this.#lists.find((other) => this.#permissionsOf(other)?.upload);
    if (!list || this.#panel) return;
    if (!event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    const over =
      event.type === "dragover" ||
      (event.type === "dragleave" && this.#root.contains(event.relatedTarget as Node | null));
    if (event.type === "drop") list.addFiles([...event.dataTransfer.files]);
    if (over === this.#dragging) return;
    this.#dragging = over;
    this.#render();
  }

  #template(): TemplateResult {
    if (this.#panel) return this.#panelTemplate(this.#panel);
    const [only, another] = this.#lists;
    return this.#browseTemplate(html`
      <div data-cl-part="picker-toolbar">
        ${this.#searchTemplate()}
        ${only && !another ? this.#addFilesTemplate(only) : nothing}
      </div>
      ${
        only && !another
          ? this.#sourceTemplate(only)
          : repeat(
              this.#lists.filter((list) => !list.given || list.visible.length),
              (list) => list.id,
              (list) => html`
                <section data-cl-part="picker-source" aria-label=${list.source.label ?? nothing}>
                  <div data-cl-part="picker-source-head">
                    <p data-cl-part="picker-title">${list.source.label}</p>
                    ${this.#addFilesTemplate(list)}
                  </div>
                  ${this.#sourceTemplate(list)}
                </section>
              `,
            )
      }
      <div data-cl-part="picker-footer">
        ${this.#countTemplate()}
        ${this.#actionTemplate("crop")}${this.#actionTemplate("edit")}${this.#actionTemplate("delete")}
        ${this.#cancelTemplate()}
        ${this.#selectTemplate()}
      </div>
    `);
  }

  #browseTemplate(content: unknown): TemplateResult {
    const onDrag = (event: DragEvent) => this.#onDrag(event);
    return html`
      <div
        data-cl-part="picker-browse"
        data-cl-dragging=${this.#dragging ? "" : nothing}
        ?hidden=${Boolean(this.#panel)}
        @dragover=${onDrag}
        @dragleave=${onDrag}
        @drop=${onDrag}
        @scroll=${(event: Event) => {
          const scroller = event.currentTarget as HTMLElement;
          this.#scrollOffset = scroller.scrollTop;
          this.#viewportSize = scroller.clientHeight;
          const opt = this.#options.virtualize;
          if (opt === false) return;
          const cfg = typeof opt === "object" ? opt : {};
          let changed = false;
          for (const list of this.#lists) {
            const range = computeVirtualGridRange({
              totalCount: list.visible.length,
              columns: this.#measuredColumns,
              rowSize: cfg.estimatedRowHeight ?? 160,
              viewportSize: this.#viewportSize,
              scrollOffset: this.#scrollOffset,
              overscan: cfg.overscan ?? 3,
              threshold: cfg.threshold ?? 80,
            });
            const key = `${list.visible.length}:${range.start}:${range.end}`;
            if (this.#lastRangeKey.get(list.id) !== key) {
              changed = true;
              break;
            }
          }
          if (changed) this.#render();
        }}
      >${content}</div>
    `;
  }

  #searchTemplate(): TemplateResult {
    const m = this.#messages;
    const [only, another] = this.#lists;
    const folder = another ? undefined : only?.trail.at(-1);
    return html`<input
      type="search"
      data-cl-part="picker-search"
      autocomplete="off"
      aria-label=${m.pickerSearch}
      placeholder=${
        folder
          ? formatMessage(m.pickerSearchFolder ?? "Search in {folder}", { folder: folder.name })
          : m.pickerSearch
      }
      .value=${live(this.#searchInputValue)}
      @input=${(event: InputEvent) => {
        this.#searchInputValue = (event.currentTarget as HTMLInputElement).value;
        this.#state = undefined;
        this.#searchSoon();
      }}
    />`;
  }

  #sourceTemplate(list: SourceList): TemplateResult {
    return html`
      ${this.#uploadsTemplate(list)}
      ${list.given ? nothing : this.#pathTemplate(list)}
      ${this.#foldersTemplate(list)}
      ${this.#gridTemplate(list)}
      ${this.#moreTemplate(list)}
    `;
  }

  #pathTemplate(list: SourceList): TemplateResult {
    const m = this.#messages;
    const crumbs = [{ id: null, name: m.pickerAllFiles }, ...list.trail];
    return html`
      <nav
        data-cl-part="picker-path"
        data-cl-source=${list.id || nothing}
        aria-label=${m.pickerPath}
      >
        <ol>
          ${crumbs.map((crumb, index) => {
            const current = index === crumbs.length - 1 && !this.#search;
            return html`
              <li>
                <button
                  type="button"
                  data-cl-part="picker-crumb"
                  aria-current=${current ? "location" : nothing}
                  @click=${() => this.#openTrail(list, list.trail.slice(0, index), "crumb")}
                >${crumb.name}</button>
              </li>
            `;
          })}
        </ol>
      </nav>
    `;
  }

  #foldersTemplate(list: SourceList): TemplateResult {
    return html`
      <ul
        data-cl-part="picker-folders"
        aria-label=${this.#messages.pickerFolders}
        ?hidden=${list.folders.length === 0}
      >
        ${repeat(
          list.folders,
          (folder) => folder.id,
          (folder) => html`
            <li>
              <button
                type="button"
                data-cl-part="picker-folder"
                @click=${() => this.#openTrail(list, [...list.trail, folder], "folder")}
              >${iconTemplate("folder", this.#options.icons)}<span>${folder.name}</span></button>
            </li>
          `,
        )}
      </ul>
    `;
  }

  #gridTemplate(list: SourceList): TemplateResult {
    const items = list.visible;
    const opt = this.#options.virtualize;
    const cfg = typeof opt === "object" ? opt : {};
    const range =
      opt === false
        ? { start: 0, end: items.length, paddingStart: 0, paddingEnd: 0, virtualized: false }
        : computeVirtualGridRange({
            totalCount: items.length,
            columns: this.#measuredColumns,
            rowSize: cfg.estimatedRowHeight ?? 160,
            viewportSize: this.#viewportSize,
            scrollOffset: this.#scrollOffset,
            overscan: cfg.overscan ?? 3,
            threshold: cfg.threshold ?? 80,
          });
    // Keep the active keyboard-focused item mounted when virtualizing.
    const activeIndex = list.active ? items.findIndex((item) => item.id === list.active) : -1;
    let slice = range.virtualized ? items.slice(range.start, range.end) : items;
    if (
      range.virtualized &&
      activeIndex >= 0 &&
      (activeIndex < range.start || activeIndex >= range.end)
    ) {
      const activeItem = items[activeIndex]!;
      slice = activeIndex < range.start ? [activeItem, ...slice] : [...slice, activeItem];
    }
    this.#lastRangeKey.set(list.id, `${items.length}:${range.start}:${range.end}`);
    return html`
      <div
        role="listbox"
        data-cl-part="picker-grid"
        data-cl-source=${list.id || nothing}
        id="${this.#id}-${this.#index(list)}grid"
        aria-label=${list.source.label ?? this.#messages.pickerFiles}
        aria-orientation="horizontal"
        aria-multiselectable=${this.#options.multiple ? "true" : nothing}
        aria-busy=${String(list.loading)}
        ?hidden=${items.length === 0}
        @keydown=${(event: KeyboardEvent) => this.#onGridKey(event, list)}
      >
        ${
          range.paddingStart > 0
            ? html`<div aria-hidden="true" data-cl-part="picker-spacer" style="grid-column:1 / -1;height:${range.paddingStart}px"></div>`
            : nothing
        }
        ${repeat(
          slice,
          (asset) => asset.id,
          (asset) => this.#itemTemplate(list, asset),
        )}
        ${
          range.paddingEnd > 0
            ? html`<div aria-hidden="true" data-cl-part="picker-spacer" style="grid-column:1 / -1;height:${range.paddingEnd}px"></div>`
            : nothing
        }
      </div>
    `;
  }

  /** Sets the ids of one source's parts apart from another's. */
  #index(list: SourceList): string {
    const index = this.#lists.indexOf(list);
    return index > 0 ? `${index}-` : "";
  }

  #itemTemplate(list: SourceList, asset: PickedAsset): TemplateResult {
    const selected = this.#selected.has(asset.id);
    return html`
      <div
        role="option"
        id="${this.#id}-${this.#index(list)}${asset.id}"
        data-cl-part="picker-item"
        aria-selected=${String(selected)}
        data-cl-state=${asset.status && !isAvailable(asset) ? asset.status : nothing}
        tabindex=${asset.id === list.active ? 0 : -1}
        data-cl-asset-id=${asset.id}
        @click=${() => this.#toggle(asset, list)}
        @dblclick=${() => {
          if (!this.#selected.has(asset.id)) this.#toggle(asset, list);
          this.select();
        }}
      >${this.#thumbTemplate(list, asset)}<span
          data-cl-part="picker-check"
          aria-hidden="true"
        >${iconTemplate("check", this.#options.icons)}</span>${this.#nameTemplate(asset)}${this.#tagTemplate(asset)}</div>
    `;
  }

  #thumbTemplate(list: SourceList, asset: PickedAsset): TemplateResult {
    return asset.previewUrl && isSafeMediaUrl(asset.previewUrl)
      ? html`<img
          data-cl-part="picker-thumb"
          src=${asset.previewUrl}
          alt=""
          loading="lazy"
          decoding="async"
        />`
      : html`<span
          data-cl-part="picker-thumb"
          data-cl-kind="file"
          aria-hidden="true"
        >${this.#fileIconNode(list, asset)}</span>`;
  }

  #nameTemplate(asset: PickedAsset): TemplateResult {
    return html`<span
      data-cl-part="picker-name"
      title=${asset.name}
      dir="auto"
    >${asset.name}</span>`;
  }

  /** What a source's list is doing, when it's empty, and more of it. */
  #moreTemplate(list: SourceList): TemplateResult {
    const m = this.#messages;
    const { errorCode: error, loading } = list;
    const items = list.visible;
    const empty =
      !loading &&
      !error &&
      items.length === 0 &&
      (Boolean(this.#search) || Boolean(list.source.accept) || list.folders.length === 0);
    const statusText = loading
      ? m.pickerLoading!
      : error
        ? (m[error] ?? "") || m.pickerFailed!
        : empty
          ? this.#search
            ? m.pickerNoMatches!
            : m.pickerEmpty!
          : "";
    // With nothing listed, the status stands in for the files.
    const tone: NoticeTone | undefined =
      items.length || !statusText ? undefined : loading ? "loading" : error ? "error" : "empty";
    return html`
      <div data-cl-part="picker-more" data-cl-notice=${tone ?? nothing}>
        <p data-cl-part="picker-status" role="status" data-cl-state=${error ? "error" : nothing} ?hidden=${!statusText}>${
          loading ? loadingTemplate(statusText, this.#options.icons) : statusText
        }</p>
        ${
          !statusText && list.announcement
            ? html`<span data-cl-part="sr" aria-live="polite">${list.announcement}</span>`
            : nothing
        }
        <button
          type="button"
          data-cl-button="outline"
          ?hidden=${!error}
          @click=${() => void list.load()}
        >${m.retry}</button>
        <button
          type="button"
          data-cl-button="outline"
          data-cl-part="picker-more-button"
          ?hidden=${loading || Boolean(error) || !list.cursor}
          @click=${(event: Event) => void this.#loadMore(list, event.currentTarget as HTMLElement)}
        >${m.pickerLoadMore}</button>
      </div>
    `;
  }

  #countTemplate(): TemplateResult {
    const count = this.#selected.size;
    return html`<span data-cl-part="picker-count" aria-live="polite">${
      count ? formatMessage(this.#messages.pickerSelectedCount, { count: String(count) }) : ""
    }</span>`;
  }

  #cancelTemplate(): TemplateResult {
    return html`<button
      type="button"
      data-cl-button="outline"
      ?hidden=${!this.#options.onCancel}
      @click=${() => this.#options.onCancel?.()}
    >${this.#messages.pickerCancel}</button>`;
  }

  #selectTemplate(): TemplateResult {
    return html`<button
      type="button"
      data-cl-button="primary"
      ?hidden=${!this.#options.onSelect}
      ?disabled=${!this.#canSelect}
      @click=${() => this.select()}
    >${this.#messages.pickerSelect}</button>`;
  }

  #focusActive(list = this.#lists[0]) {
    if (!list?.active) return;
    this.#gridOf(list)
      ?.querySelector<HTMLElement>(`[data-cl-asset-id="${CSS.escape(list.active)}"]`)
      ?.focus();
  }

  /** How many options sit in a row of the grid, from computed tracks or laid-out rows. */
  #columns(grid: HTMLElement) {
    if (typeof getComputedStyle === "function") {
      const tracks = getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/);
      if (tracks.length > 0 && tracks.every((track) => track.endsWith("px"))) return tracks.length;
    }
    const options = [...grid.querySelectorAll<HTMLElement>('[role="option"]')];
    const top = options[0]?.offsetTop;
    const columns = options.findIndex((option) => option.offsetTop !== top);
    const result = columns > 0 ? columns : Math.max(1, options.length);
    this.#measuredColumns = result;
    return result;
  }

  #onGridKey(event: KeyboardEvent, list: SourceList) {
    const grid = event.currentTarget as HTMLElement;
    const items = list.visible;
    const index = items.findIndex((item) => item.id === list.active);
    if (index < 0) return;
    const columns = this.#columns(grid);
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
      const previousActive = list.active;
      const next = Math.min(last, Math.max(0, moves[event.key]!));
      list.active = items[next]!.id;
      if (previousActive && previousActive !== list.active) {
        grid
          .querySelector<HTMLElement>(`[data-cl-asset-id="${CSS.escape(previousActive)}"]`)
          ?.setAttribute("tabindex", "-1");
      }
      const nextOption = grid.querySelector<HTMLElement>(
        `[data-cl-asset-id="${CSS.escape(list.active)}"]`,
      );
      nextOption?.setAttribute("tabindex", "0");
      nextOption?.focus();
    } else if (event.key === " ") {
      event.preventDefault();
      this.#toggle(items[index]!, list);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (!this.#selected.has(items[index]!.id)) this.#toggle(items[index]!, list);
      this.select();
    }
  }
}

/**
 * Mounts the media picker into `root`, which it owns until `destroy`. With `layout`, what's inside
 * `root` is the app's, and the picker draws only the parts the app gave a place.
 */
export const createMediaPicker = (
  root: HTMLElement,
  options: MediaPickerOptions,
  layout?: PieceLayout,
): MediaPicker => new Picker(root, options, layout);

/** The picker's first page, or that it's loading, until it mounts. */
export const pickerPreviewHtml = (options: Partial<MediaPickerOptions>): string =>
  new Picker(ServerRoot.element(), options as MediaPickerOptions).html();

/** The picker as a server draws it for a layout of the app's own: its parts, and its state. */
export const pickerPreview = (options: MediaPickerOptions): PiecesPreview<MediaPickerState> => {
  const picker = new Picker(ServerRoot.element(), options);
  return { templates: (name, key) => picker.piece(name, key), state: picker.state };
};
