// One place the media picker lists files from: a folder a client token reads, or files the app gives.
// It loads, searches, uploads and looks again at files being checked, and leaves drawing to the picker.
import { createUploadController, type UploadItem } from "../BrowserUpload";
import type { WidgetIcons } from "../Icons";
import type { CalmLensMessages } from "../Messages";
import type { UploadController, UploadControllerOptions } from "../UploadController";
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

/** A file your app lists itself. It needs a `url` or `previewUrl` to be seen, and a `url` to be cropped. */
export type PickerSourceItem = Pick<PickedAsset, "id" | "name" | "mimeType"> & Partial<PickedAsset>;

/** How a source's files are uploaded, as `CalmLensUploader` takes it. */
type SourceUpload = Pick<
  UploadControllerOptions<File>,
  "upload" | "checkStatus" | "maxFileSizeInBytes" | "byType"
>;

export interface PickerSource extends SourceUpload {
  /** Your own name for it, to tell the picker's sources apart. */
  id: string;
  /** Its heading, and what a screen reader calls its files. */
  label?: string;
  /**
   * Files your app lists itself, such as the ones on the page. Nothing is loaded for them. They can
   * be added to with `upload`, and changed with `onEdit` and `onDelete`: pass new `items` after.
   */
  items?: readonly PickerSourceItem[];
  /** Saves a new name or description for one of `items`. */
  onEdit?: (
    asset: PickedAsset,
    changes: { name?: string; altText?: string },
  ) => void | Promise<void>;
  /** Deletes one of `items`. */
  onDelete?: (asset: PickedAsset) => void | Promise<void>;
  /** The folder ID shown first (`fldr_…`). Defaults to the token's root folder or project root. */
  folderId?: string;
  /** File types to list, comma-separated. Defaults to the picker's `accept`. */
  accept?: string;
  /** This source's own client token. Without one of these three, it uses the picker's. */
  token?: string;
  getToken?: PickerTokenSource;
  tokenUrl?: string;
}

/** What a source needs of the picker it's in. */
export interface SourceHost {
  readonly root: HTMLElement;
  readonly options: {
    projectId?: string;
    baseUrl?: string;
    fetch?: PickerFetch;
    messages?: Partial<CalmLensMessages>;
    icons?: WidgetIcons;
  };
  readonly messages: CalmLensMessages;
  readonly search: string;
  changed(): void;
  /** Uses the latest copy of files already shown or chosen. */
  replace(assets: readonly PickedAsset[]): void;
  /** Chooses a file the reader just added, unless that would replace what they chose since. */
  choose(asset: PickedAsset): void;
}

/** How soon to look again at files that are being checked, and the longest wait between looks. */
const CHECK_AGAIN_MS = 3000;
const CHECK_AGAIN_MAX_MS = 30_000;
/** The most files one look can ask for. */
const CHECK_AGAIN_FILES = 100;

const filled = new WeakMap<PickerSourceItem, PickedAsset>();

/** One of the app's own files, with what it left out empty. */
const fill = (item: PickerSourceItem): PickedAsset => {
  const known = filled.get(item);
  if (known) return known;
  const [family] = item.mimeType.split("/");
  const asset: PickedAsset = {
    kind: family === "image" || family === "video" || family === "audio" ? family : "file",
    size: 0,
    width: null,
    height: null,
    folderId: null,
    createdAt: 0,
    visibility: "public",
    url: "",
    previewUrl: item.url ?? null,
    altText: "",
    ...item,
  };
  filled.set(item, asset);
  return asset;
};

const apiKeyOf = (options: SourceHost["options"], source: PickerSource) =>
  JSON.stringify([
    options.projectId,
    source.token,
    source.tokenUrl,
    options.baseUrl,
    source.accept,
    Boolean(source.getToken),
    Boolean(source.items),
  ]);

export class SourceList {
  readonly #host: SourceHost;
  #source: PickerSource;
  #key: string;
  #api: PickerApi;
  #items: PickedAsset[] = [];
  /** Files listed first where the picker opened: the ones it began with, and new uploads. */
  #first: PickedAsset[] = [];
  #request: AbortController | undefined;
  #uploadsKey = "";
  #uploads: UploadController<File> | undefined;
  /** Finished uploads looked up already, with whether the token can list them. */
  readonly #lookedUp = new Map<string, "listing" | "unlisted">();
  /** New uploads to choose once they've been checked. */
  readonly #chooseWhenReady = new Set<string>();
  #checkTimer: ReturnType<typeof setTimeout> | undefined;
  #checkDelay = CHECK_AGAIN_MS;
  #stopped = false;

  trail: PickerFolder[] = [];
  folders: PickerFolder[] = [];
  cursor: string | null | undefined;
  loading = false;
  errorCode: string | undefined;
  announcement = "";
  /** The asset whose option is in the tab order. */
  active: string | undefined;

  constructor(host: SourceHost, source: PickerSource, page?: PickerPage) {
    this.#host = host;
    this.#source = source;
    this.#key = apiKeyOf(host.options, source);
    this.#api = this.#createApi();
    if (!page) return;
    this.#items = [...page.items];
    this.folders = [...page.folders];
    this.cursor = page.nextCursor;
  }

  get source(): PickerSource {
    return this.#source;
  }

  get id(): string {
    return this.#source.id;
  }

  /** Whether the app lists its files, so there's nothing to load, browse or upload. */
  get given(): boolean {
    return Boolean(this.#source.items);
  }

  get #given(): PickedAsset[] {
    return (this.#source.items ?? []).map(fill);
  }

  get permissions(): PickerPermissions | undefined {
    if (!this.given) return this.#api.permissions;
    const { upload, onEdit, onDelete } = this.#source;
    return {
      upload: Boolean(upload),
      update: Boolean(onEdit),
      delete: Boolean(onDelete),
      includeUnavailable: true,
    };
  }

  get uploads(): UploadController<File> | undefined {
    return this.#uploads;
  }

  get visible(): PickedAsset[] {
    const { search } = this.#host;
    if (this.given) {
      const wanted = search.toLocaleLowerCase();
      return this.#given.filter(
        ({ name, altText }) =>
          !wanted || `${name} ${altText ?? ""}`.toLocaleLowerCase().includes(wanted),
      );
    }
    if (search || this.trail.length) return this.#items;
    const first = new Set(this.#first.map((asset) => asset.id));
    return first.size
      ? [...this.#first, ...this.#items.filter((asset) => !first.has(asset.id))]
      : this.#items;
  }

  #createApi() {
    const { projectId, baseUrl, fetch } = this.#host.options;
    const { token, tokenUrl } = this.#source;
    return new PickerApi({
      // Needed by every source the app doesn't list itself.
      projectId: projectId!,
      token,
      tokenUrl,
      baseUrl,
      fetch,
      // Read at call time, so a changed function is used without listing again.
      getToken: this.#source.getToken ? () => this.#source.getToken!() : undefined,
    });
  }

  /** Takes new options, and says whether its files are other ones now or only need listing again. */
  update(source: PickerSource): "other" | "reload" | undefined {
    const previous = this.#source;
    this.#source = source;
    const key = apiKeyOf(this.#host.options, source);
    const other = key !== this.#key;
    const uploads = this.#uploads;
    if (uploads && source.items !== previous.items)
      for (const item of uploads.getSnapshot().items) void this.#listUpload(uploads, item);
    if (other) {
      this.#key = key;
      this.#api = this.#createApi();
      this.#first = [];
      this.stopUploads();
    }
    const moved = (source.folderId ?? undefined) !== (previous.folderId ?? undefined);
    if (moved) this.trail = [];
    return other ? "other" : moved ? "reload" : undefined;
  }

  /** Gets the first token, which says what it allows. */
  async ready(): Promise<void> {
    if (!this.given) await this.#api.ready();
  }

  async load(more = false): Promise<void> {
    this.#request?.abort();
    if (this.given) {
      this.loading = false;
      this.errorCode = undefined;
      this.folders = [];
      this.cursor = undefined;
      this.#host.changed();
      return;
    }
    const request = new AbortController();
    this.#request = request;
    this.loading = true;
    this.errorCode = undefined;
    if (!more) {
      this.#items = [];
      this.folders = [];
      this.cursor = undefined;
      this.active = undefined;
    }
    this.#host.changed();
    try {
      const page = await this.#api.list(
        {
          folderId: this.trail.at(-1)?.id ?? this.#source.folderId,
          search: this.#host.search,
          accept: this.#source.accept,
          cursor: more ? this.cursor : undefined,
        },
        request.signal,
      );
      if (request.signal.aborted || this.#stopped) return;
      const known = new Set(this.#items.map((item) => item.id));
      this.#items = [...this.#items, ...page.items.filter((item) => !known.has(item.id))];
      if (!more) this.folders = this.#host.search ? [] : page.folders;
      this.cursor = page.nextCursor;
      const count = this.#items.length;
      const { pickerFile, pickerFiles } = this.#host.messages;
      this.announcement = `${new Intl.NumberFormat().format(count)} ${
        count === 1 ? pickerFile : pickerFiles
      }`;
    } catch (error) {
      if (request.signal.aborted || this.#stopped) return;
      this.errorCode = error instanceof PickerApiError ? error.code : "sdk/network-error";
      this.announcement = "";
    }
    this.loading = false;
    this.#checkDelay = CHECK_AGAIN_MS;
    this.#host.changed();
    this.#checkAgainLater();
  }

  /** The given files, without any it can't list. */
  async find(ids: readonly string[]): Promise<PickedAsset[]> {
    if (this.given) return this.#given.filter(({ id }) => ids.includes(id));
    const api = this.#api;
    const found = await api.get(ids).catch(() => []);
    return this.#stopped || api !== this.#api ? [] : found;
  }

  /** Lists files before the others. */
  putFirst(assets: readonly PickedAsset[]): void {
    if (this.given) return;
    const ids = new Set(assets.map(({ id }) => id));
    this.#first = [...assets, ...this.#first.filter((other) => !ids.has(other.id))];
  }

  replace(byId: ReadonlyMap<string, PickedAsset>): void {
    const latest = (asset: PickedAsset) => byId.get(asset.id) ?? asset;
    this.#items = this.#items.map(latest);
    this.#first = this.#first.map(latest);
  }

  get(id: string): PickedAsset | undefined {
    return [...this.#given, ...this.#first, ...this.#items].find((asset) => asset.id === id);
  }

  has(id: string): boolean {
    return Boolean(this.get(id));
  }

  async change(id: string, changes: { name?: string; altText?: string }): Promise<PickedAsset> {
    if (!this.given) return this.#api.update(id, changes);
    const asset = this.get(id)!;
    await this.#source.onEdit?.(asset, changes);
    return { ...(this.get(id) ?? asset), ...changes };
  }

  async delete(id: string): Promise<void> {
    if (this.given) {
      await this.#source.onDelete?.(this.get(id)!);
      return;
    }
    await this.#api.delete(id);
    this.#items = this.#items.filter((asset) => asset.id !== id);
    this.#first = this.#first.filter((asset) => asset.id !== id);
  }

  /** Looks again at listed files that are still being checked, less often the longer they take. */
  #checkAgainLater() {
    clearTimeout(this.#checkTimer);
    if (this.given || this.#stopped) return;
    const checking = this.visible.filter((asset) => asset.status === "checking");
    if (!checking.length) return;
    this.#checkTimer = setTimeout(async () => {
      const api = this.#api;
      const found = await this.find(checking.slice(0, CHECK_AGAIN_FILES).map((asset) => asset.id));
      if (this.#stopped || api !== this.#api) return;
      const settled = found.filter((asset) => asset.status !== "checking");
      if (settled.length) this.#host.replace(settled);
      for (const asset of settled)
        if (this.#chooseWhenReady.delete(asset.id)) this.#host.choose(asset);
      this.#checkDelay = Math.min(this.#checkDelay * 1.5, CHECK_AGAIN_MAX_MS);
      this.#checkAgainLater();
    }, this.#checkDelay);
  }

  addFiles(files: readonly File[]): void {
    const { permissions } = this;
    if (!permissions?.upload || !files.length) return;
    const { uploaderId } = permissions;
    const { upload, checkStatus, maxFileSizeInBytes, byType } = this.#source;
    const { projectId, baseUrl, fetch, messages, icons } = this.#host.options;
    const options = {
      projectId,
      ...(this.given
        ? { upload, checkStatus }
        : { uploaderId, getToken: () => this.#api.uploadToken() }),
      maxFileSizeInBytes,
      byType,
      accept: this.#source.accept,
      multiple: true,
      baseUrl,
      messages,
      icons,
      element: () => this.#host.root,
      ...(fetch ? { fetch: fetch as typeof globalThis.fetch } : {}),
    };
    if (this.#uploads && this.#uploadsKey === (uploaderId ?? "")) this.#uploads.setOptions(options);
    else {
      this.stopUploads();
      this.#uploadsKey = uploaderId ?? "";
      const uploads = createUploadController(options);
      this.#uploads = uploads;
      // The project's human check setting, for uploaders that ask for one.
      if (uploaderId) void uploads.loadTheme().catch(() => {});
      uploads.subscribe(({ items }) => {
        if (uploads !== this.#uploads) return;
        for (const item of items) void this.#listUpload(uploads, item);
        this.#host.changed();
      });
    }
    this.#uploads!.addFiles(files);
  }

  isUnlisted(key: string): boolean {
    return this.#lookedUp.get(key) === "unlisted";
  }

  retryUpload(key: string): void {
    this.#lookedUp.delete(key);
    void this.#uploads?.retry(key);
  }

  /** Swaps a finished upload for the file it became, when the token can list it. */
  async #listUpload(uploads: UploadController<File>, item: UploadItem) {
    const { key, assetId } = item;
    if (item.stage !== "complete" || !assetId || this.#lookedUp.has(key)) return;
    // The app lists it in its own time.
    if (this.given && !this.has(assetId)) return;
    this.#lookedUp.set(key, "listing");
    const [asset] = await this.find([assetId]);
    if (this.#stopped || uploads !== this.#uploads) return;
    if (!asset) {
      this.#lookedUp.set(key, "unlisted");
      this.#host.changed();
      return;
    }
    this.putFirst([asset]);
    if (asset.status === "checking") this.#chooseWhenReady.add(asset.id);
    uploads.remove(key);
    this.#host.choose(asset);
    this.#host.changed();
    this.#checkDelay = CHECK_AGAIN_MS;
    this.#checkAgainLater();
  }

  stopUploads(): void {
    this.#uploads?.clear();
    this.#uploads = undefined;
    this.#lookedUp.clear();
    this.#chooseWhenReady.clear();
  }

  stop(): void {
    this.#stopped = true;
    clearTimeout(this.#checkTimer);
    this.stopUploads();
    this.#request?.abort();
  }
}
