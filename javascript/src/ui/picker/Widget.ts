// The media picker, framework-free so `<calmlens-media-picker>` and the React, Vue and Svelte
// components mount the same one: a site's folders and assets, a search box, and a grid to choose
// one asset or several from, which returns each one's ID and URL.

import { getFileIcon, renderFileIconSvg } from "../FileIcons";
import { ICON_ATTRIBUTES, ICONS, type IconName } from "../Icons";
import { type CalmLensMessages, formatMessage, resolveMessages } from "../Messages";
import { applySiteTheme, type SiteTheme } from "../SiteTheme";
import {
  type PickedAsset,
  PickerApi,
  PickerApiError,
  type PickerFetch,
  type PickerFolder,
  type PickerPage,
  type PickerTokenSource,
} from "./Api";

export interface MediaPickerOptions {
  /** The site's ID, `site_…`, whose assets are listed. */
  site: string;
  /** A first page already authorized for this reader, site, folder and filter. */
  initialPage?: PickerPage;
  /** A picker token from your server (`sites.createPickerToken`). */
  token?: string;
  /** Returns a fresh picker token from your server, when there's no `token` and once it expires. */
  getToken?: PickerTokenSource;
  /** An endpoint on your server that answers a `POST` of `{ siteId }` with `{ token }`. */
  tokenUrl?: string;
  /** Lets more than one asset be chosen. Defaults to `false`. */
  multiple?: boolean;
  /** The most assets that can be chosen with `multiple`. */
  maxSelected?: number;
  /** File types to list, as in an `<input accept>`: `image/*`, `video/mp4`. */
  accept?: string;
  /** The folder shown first, `/` (the top) by default. */
  folder?: string;
  /** The API's base URL, for local development. */
  baseUrl?: string;
  messages?: Partial<CalmLensMessages>;
  /**
   * The site's theme, as the comments widget takes it: its colours are worked out for contrast
   * and drawn with the picker's own background.
   */
  theme?: SiteTheme | null;
  /** Called with the chosen assets when the select button is pressed. */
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
  "site",
  "initialPage",
  "token",
  "getToken",
  "tokenUrl",
  "multiple",
  "maxSelected",
  "accept",
  "folder",
  "baseUrl",
  "messages",
  "theme",
  "onSelect",
  "onCancel",
  "onSelectionChange",
  "fetch",
] as const satisfies readonly (keyof MediaPickerOptions)[];

export interface MediaPicker {
  /** Shows the latest options; the list loads again only when the site, token source or filter changed. */
  update(options: MediaPickerOptions): void;
  /** The chosen assets. */
  readonly selected: readonly PickedAsset[];
  /** Clears the choice. */
  clearSelection(): void;
  destroy(): void;
}

const SEARCH_DELAY_MS = 250;
const THUMB_SIZE = 40;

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

const icon = (name: IconName) => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (const [attribute, value] of Object.entries(ICON_ATTRIBUTES))
    svg.setAttribute(attribute, value);
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", ICONS[name]);
  svg.append(path);
  return svg;
};

const normaliseFolder = (folder: string | undefined) => {
  const parts = (folder ?? "/").split("/").filter(Boolean);
  return `/${parts.join("/")}`;
};

/** The folders from the top down to `folder`, for the breadcrumb. */
const pathOf = (folder: string): PickerFolder[] => {
  const parts = folder.split("/").filter(Boolean);
  return parts.map((name, index) => ({ name, path: `/${parts.slice(0, index + 1).join("/")}` }));
};

let nextPickerId = 0;

/** Placeholder tiles while the first page loads, and while a further page does. */
const PLACEHOLDERS = 8;
const PLACEHOLDERS_MORE = 4;

class Picker implements MediaPicker {
  readonly #root: HTMLElement;
  #options: MediaPickerOptions;
  #api: PickerApi;
  #apiKey: string;
  #messages: CalmLensMessages;
  readonly #id = `calmlens-picker-${++nextPickerId}`;

  #folder: string;
  #search = "";
  #items: PickedAsset[] = [];
  #folders: PickerFolder[] = [];
  #cursor: string | null | undefined;
  #loading = false;
  #errorCode: string | undefined;
  #selected = new Map<string, PickedAsset>();
  /** The asset whose option is in the tab order. */
  #active: string | undefined;
  #request: AbortController | undefined;
  #searchTimer: ReturnType<typeof setTimeout> | undefined;

  readonly #searchInput: HTMLInputElement;
  readonly #path: HTMLOListElement;
  readonly #folderList: HTMLUListElement;
  readonly #grid: HTMLDivElement;
  /** Tiles standing in for the files while a page loads, in the grid's columns. */
  readonly #placeholders: HTMLDivElement;
  readonly #status: HTMLParagraphElement;
  readonly #retry: HTMLButtonElement;
  readonly #more: HTMLButtonElement;
  readonly #count: HTMLSpanElement;
  readonly #cancel: HTMLButtonElement;
  readonly #confirm: HTMLButtonElement;

  constructor(root: HTMLElement, options: MediaPickerOptions) {
    this.#root = root;
    this.#options = options;
    this.#messages = resolveMessages(options.messages);
    this.#api = this.#createApi();
    this.#apiKey = this.#apiKeyOf(options);
    this.#folder = normaliseFolder(options.folder);

    this.#searchInput = el("input", {
      type: "search",
      class: "calmlens-picker__search",
      autocomplete: "off",
    });
    this.#searchInput.addEventListener("input", () => {
      clearTimeout(this.#searchTimer);
      this.#searchTimer = setTimeout(() => {
        this.#search = this.#searchInput.value.trim();
        void this.#load();
      }, SEARCH_DELAY_MS);
    });
    this.#path = el("ol");
    this.#folderList = el("ul", { class: "calmlens-picker__folders" });
    this.#grid = el("div", {
      role: "listbox",
      class: "calmlens-picker__grid",
      id: `${this.#id}-grid`,
    });
    this.#grid.addEventListener("keydown", (event) => this.#onGridKey(event));
    this.#placeholders = el("div", {
      class: "calmlens-picker__grid",
      "data-placeholder": "",
      "aria-hidden": "true",
      hidden: true,
    });
    this.#status = el("p", { class: "calmlens-picker__status", role: "status" });
    this.#retry = el("button", { type: "button", class: "calmlens-button", hidden: true });
    this.#retry.addEventListener("click", () => void this.#load());
    this.#more = el("button", {
      type: "button",
      class: "calmlens-button",
      "data-variant": "outline",
      hidden: true,
    });
    this.#more.addEventListener("click", () => void this.#load(true));
    this.#count = el("span", { class: "calmlens-picker__count", "aria-live": "polite" });
    this.#cancel = el("button", {
      type: "button",
      class: "calmlens-button",
      "data-variant": "outline",
    });
    this.#cancel.addEventListener("click", () => this.#options.onCancel?.());
    this.#confirm = el("button", { type: "button", class: "calmlens-button" });
    this.#confirm.addEventListener("click", () => this.#select());

    root.classList.add("calmlens-picker");
    root.replaceChildren(
      el("div", { class: "calmlens-picker__toolbar" }, [this.#searchInput]),
      el("nav", { class: "calmlens-picker__path" }, [this.#path]),
      this.#folderList,
      this.#grid,
      this.#placeholders,
      el("div", { class: "calmlens-picker__more" }, [this.#status, this.#retry, this.#more]),
      el("div", { class: "calmlens-picker__footer" }, [this.#count, this.#cancel, this.#confirm]),
    );
    this.#applyTheme();
    if (options.initialPage) {
      this.#items = [...options.initialPage.items];
      this.#folders = [...options.initialPage.folders];
      this.#cursor = options.initialPage.nextCursor;
      this.#renderAll();
    } else void this.#load();
  }

  #applyTheme() {
    applySiteTheme(this.#root, this.#options.theme ?? undefined);
  }

  get selected(): readonly PickedAsset[] {
    return [...this.#selected.values()];
  }

  #apiKeyOf(options: MediaPickerOptions) {
    return JSON.stringify([
      options.site,
      options.token,
      options.tokenUrl,
      options.baseUrl,
      options.accept,
    ]);
  }

  #createApi() {
    const { site, token, tokenUrl, baseUrl, fetch } = this.#options;
    return new PickerApi({
      siteId: site,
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
    this.#options = options;
    this.#messages = resolveMessages(options.messages);
    const key = this.#apiKeyOf(options);
    let reload = false;
    if (key !== this.#apiKey || Boolean(options.getToken) !== Boolean(previous.getToken)) {
      this.#apiKey = key;
      this.#api = this.#createApi();
      this.#selected.clear();
      reload = true;
    }
    if (normaliseFolder(options.folder) !== normaliseFolder(previous.folder)) {
      this.#folder = normaliseFolder(options.folder);
      reload = true;
    }
    if (!options.multiple && this.#selected.size > 1) {
      const first = this.selected[0]!;
      this.#selected = new Map([[first.id, first]]);
    }
    if (options.theme !== previous.theme) this.#applyTheme();
    this.#renderChrome();
    if (reload) void this.#load();
    else this.#renderGrid();
  }

  clearSelection() {
    this.#selected.clear();
    this.#renderGrid();
    this.#selectionChanged();
  }

  destroy() {
    clearTimeout(this.#searchTimer);
    this.#request?.abort();
    applySiteTheme(this.#root, undefined);
    this.#root.replaceChildren();
    this.#root.classList.remove("calmlens-picker");
  }

  async #load(more = false) {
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
    this.#renderAll();
    try {
      const page = await this.#api.list(
        {
          folder: this.#folder,
          search: this.#search,
          accept: this.#options.accept,
          cursor: more ? this.#cursor : undefined,
        },
        request.signal,
      );
      if (request.signal.aborted) return;
      const known = new Set(this.#items.map((item) => item.id));
      this.#items = [...this.#items, ...page.items.filter((item) => !known.has(item.id))];
      if (!more) this.#folders = this.#search ? [] : page.folders;
      this.#cursor = page.nextCursor;
    } catch (error) {
      if (request.signal.aborted) return;
      this.#errorCode = error instanceof PickerApiError ? error.code : "sdk/network-error";
    }
    this.#loading = false;
    this.#renderAll();
  }

  #open(folder: string) {
    this.#folder = folder;
    this.#search = "";
    this.#searchInput.value = "";
    void this.#load();
  }

  #toggle(asset: PickedAsset) {
    const { multiple, maxSelected } = this.#options;
    if (this.#selected.has(asset.id)) this.#selected.delete(asset.id);
    else if (!multiple) this.#selected = new Map([[asset.id, asset]]);
    else if (maxSelected === undefined || this.#selected.size < maxSelected)
      this.#selected.set(asset.id, asset);
    else return;
    this.#active = asset.id;
    this.#renderGrid();
    this.#selectionChanged();
  }

  #selectionChanged() {
    this.#renderFooter();
    this.#options.onSelectionChange?.([...this.#selected.values()]);
  }

  #select() {
    if (this.#selected.size === 0) return;
    this.#options.onSelect?.([...this.#selected.values()]);
  }

  #renderAll() {
    this.#renderChrome();
    this.#renderGrid();
  }

  /** Labels, the breadcrumb, the folders and the footer. */
  #renderChrome() {
    const m = this.#messages;
    this.#searchInput.setAttribute("aria-label", m.pickerSearch);
    this.#searchInput.placeholder = m.pickerSearch;
    this.#path.parentElement?.setAttribute("aria-label", m.pickerPath);
    this.#folderList.setAttribute("aria-label", m.pickerFolders);
    this.#grid.setAttribute("aria-label", m.pickerFiles);
    if (this.#options.multiple) this.#grid.setAttribute("aria-multiselectable", "true");
    else this.#grid.removeAttribute("aria-multiselectable");
    this.#grid.setAttribute("aria-busy", String(this.#loading));

    const crumbs = [{ name: m.pickerAllFiles, path: "/" }, ...pathOf(this.#folder)];
    this.#path.replaceChildren(
      ...crumbs.map((crumb, index) => {
        const current = index === crumbs.length - 1 && !this.#search;
        const button = el(
          "button",
          {
            type: "button",
            class: "calmlens-picker__crumb",
            "aria-current": current ? "location" : undefined,
          },
          [crumb.name],
        );
        button.addEventListener("click", () => this.#open(crumb.path));
        return el("li", {}, [button]);
      }),
    );

    this.#folderList.hidden = this.#folders.length === 0;
    this.#folderList.replaceChildren(
      ...this.#folders.map((folder) => {
        const button = el("button", { type: "button", class: "calmlens-picker__folder" }, [
          icon("folder"),
          el("span", {}, [folder.name]),
        ]);
        button.addEventListener("click", () => this.#open(folder.path));
        return el("li", {}, [button]);
      }),
    );

    const error = this.#errorCode;
    const empty = !this.#loading && !error && this.#items.length === 0;
    this.#status.textContent = this.#loading
      ? m.pickerLoading
      : error
        ? m[error] || m.pickerFailed
        : empty
          ? this.#search
            ? m.pickerNoMatches
            : m.pickerEmpty
          : "";
    this.#status.hidden = !this.#status.textContent;
    this.#retry.hidden = !error;
    this.#retry.textContent = m.retry;
    this.#more.hidden = this.#loading || Boolean(error) || !this.#cursor;
    // A first page fills the space of a few rows of tiles, a further one adds a row after the grid.
    this.#placeholders.hidden = !this.#loading;
    this.#placeholders.replaceChildren(
      ...Array.from(
        { length: this.#loading ? (this.#items.length ? PLACEHOLDERS_MORE : PLACEHOLDERS) : 0 },
        () =>
          el("div", { class: "calmlens-picker__item" }, [
            el("span", { class: "calmlens-picker__thumb" }),
            el("span", { class: "calmlens-picker__name" }, ["\u00a0"]),
          ]),
      ),
    );
    this.#more.textContent = m.pickerLoadMore;
    this.#renderFooter();
  }

  #renderFooter() {
    const m = this.#messages;
    const count = this.#selected.size;
    this.#count.textContent = count
      ? formatMessage(m.pickerSelectedCount, { count: String(count) })
      : "";
    this.#cancel.hidden = !this.#options.onCancel;
    this.#cancel.textContent = m.pickerCancel;
    this.#confirm.textContent = m.pickerSelect;
    this.#confirm.disabled = count === 0;
  }

  #renderGrid() {
    const focused = this.#grid.contains(this.#root.ownerDocument.activeElement);
    if (!this.#active || !this.#items.some((item) => item.id === this.#active)) {
      this.#active =
        this.#items.find((item) => this.#selected.has(item.id))?.id ?? this.#items[0]?.id;
    }
    this.#grid.hidden = this.#items.length === 0;
    this.#grid.replaceChildren(
      ...this.#items.map((asset) => {
        const selected = this.#selected.has(asset.id);
        const thumb = asset.previewUrl
          ? el("img", {
              class: "calmlens-picker__thumb",
              src: asset.previewUrl,
              alt: "",
              loading: "lazy",
              decoding: "async",
            })
          : el("span", {
              class: "calmlens-picker__thumb",
              "data-kind": "file",
              "aria-hidden": "true",
            });
        if (!asset.previewUrl) {
          thumb.innerHTML = renderFileIconSvg(
            getFileIcon({ name: asset.name, type: asset.mimeType }),
            THUMB_SIZE,
          );
        }
        const option = el(
          "div",
          {
            role: "option",
            id: `${this.#id}-${asset.id}`,
            class: "calmlens-picker__item",
            "aria-selected": String(selected),
            tabindex: asset.id === this.#active ? 0 : -1,
            "data-asset-id": asset.id,
          },
          [
            thumb,
            el("span", { class: "calmlens-picker__check", "aria-hidden": "true" }, [icon("check")]),
            el("span", { class: "calmlens-picker__name" }, [asset.name]),
          ],
        );
        option.addEventListener("click", () => this.#toggle(asset));
        option.addEventListener("dblclick", () => {
          if (!this.#selected.has(asset.id)) this.#toggle(asset);
          this.#select();
        });
        return option;
      }),
    );
    if (focused) this.#focusActive();
  }

  #focusActive() {
    if (!this.#active) return;
    this.#grid.querySelector<HTMLElement>(`[data-asset-id="${CSS.escape(this.#active)}"]`)?.focus();
  }

  /** How many options sit in a row of the grid, from where they're laid out. */
  #columns() {
    const options = [...this.#grid.children] as HTMLElement[];
    const top = options[0]?.offsetTop;
    const columns = options.findIndex((option) => option.offsetTop !== top);
    return columns > 0 ? columns : Math.max(1, options.length);
  }

  #onGridKey(event: KeyboardEvent) {
    const index = this.#items.findIndex((item) => item.id === this.#active);
    if (index < 0) return;
    const columns = this.#columns();
    const last = this.#items.length - 1;
    const moves: Record<string, number> = {
      ArrowRight: index + 1,
      ArrowLeft: index - 1,
      // A layout with one row (or none measured) moves up and down one at a time.
      ArrowDown: index + (columns >= this.#items.length ? 1 : columns),
      ArrowUp: index - (columns >= this.#items.length ? 1 : columns),
      Home: 0,
      End: last,
    };
    if (event.key in moves) {
      event.preventDefault();
      const next = Math.min(last, Math.max(0, moves[event.key]!));
      this.#active = this.#items[next]!.id;
      for (const option of this.#grid.children) {
        option.setAttribute(
          "tabindex",
          option.getAttribute("data-asset-id") === this.#active ? "0" : "-1",
        );
      }
      this.#focusActive();
    } else if (event.key === " ") {
      event.preventDefault();
      this.#toggle(this.#items[index]!);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (!this.#selected.has(this.#items[index]!.id)) this.#toggle(this.#items[index]!);
      this.#select();
    }
  }
}

/** Mounts the media picker into `root`, which it owns until `destroy`. */
export const createMediaPicker = (root: HTMLElement, options: MediaPickerOptions): MediaPicker =>
  new Picker(root, options);
