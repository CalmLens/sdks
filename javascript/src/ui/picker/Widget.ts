// The media picker, framework-free so `<calmlens-media-picker>` and the React, Vue and Svelte
// components mount the same one: a project's folders and assets, a search box, and a grid to choose
// one asset or several from, which returns each one's ID and URL.

import { html, nothing, render, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { repeat } from "lit-html/directives/repeat.js";
import { createFileIconSvg, fileIconMarkup, getFileIcon } from "../FileIcons";
import { iconPath, type WidgetIcons } from "../Icons";
import { type CalmLensMessages, formatMessage, resolveMessages } from "../Messages";
import { ServerRoot } from "../MountedWidget";
import { isSafeMediaUrl } from "../SafeUrl";
import { type Markup, templateHtml } from "../ServerHtml";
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
  /** The project's ID, `proj_…`, whose assets are listed. */
  projectId: string;
  /** A first page already authorized for this reader, project, folder and filter. */
  initialPage?: PickerPage;
  /** A client token (`clct_…`) with `read` capability from your server (`clientTokens.sign`). */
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
  /** The API's base URL, for local development. */
  baseUrl?: string;
  messages?: Partial<CalmLensMessages>;
  icons?: WidgetIcons;
  /**
   * The project's theme, as the comments widget takes it: its colours are worked out for contrast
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
  "projectId",
  "initialPage",
  "token",
  "getToken",
  "tokenUrl",
  "multiple",
  "maxSelected",
  "accept",
  "folderId",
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

let nextPickerId = 0;

/** Placeholder tiles while the first page loads, and while a further page does. */
const PLACEHOLDERS = 8;
const PLACEHOLDERS_MORE = 4;

const pickerIconTemplate = (name: "folder" | "check", icons?: WidgetIcons): TemplateResult => html`
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d=${iconPath(name, icons)} />
  </svg>
`;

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
    if (initialPage) this.#render();
    else void this.#load();
  }

  /** The first page, or that it's loading, for a server to send. */
  html(): string {
    return templateHtml(this.#template());
  }

  #applyTheme() {
    applySiteTheme(this.#root, this.#options.theme ?? undefined);
  }

  get selected(): readonly PickedAsset[] {
    return [...this.#selected.values()];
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
      const first = this.selected[0]!;
      this.#selected = new Map([[first.id, first]]);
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
      Boolean(options.onCancel) !== Boolean(previous.onCancel);
    if (reload) void this.#load();
    else if (visualChanged) this.#render();
    if (selectionCleared || selectionTrimmed) {
      this.#options.onSelectionChange?.([...this.#selected.values()]);
    }
  }

  clearSelection() {
    this.#selected.clear();
    this.#selectionChanged();
  }

  destroy() {
    this.#destroyed = true;
    clearTimeout(this.#searchTimer);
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
    this.#render();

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
    this.#options.onSelectionChange?.([...this.#selected.values()]);
  }

  #select() {
    if (this.#selected.size === 0) return;
    this.#options.onSelect?.([...this.#selected.values()]);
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

  #template(): TemplateResult {
    if (!this.#active || !this.#items.some((item) => item.id === this.#active)) {
      this.#active =
        this.#items.find((item) => this.#selected.has(item.id))?.id ?? this.#items[0]?.id;
    }

    const m = this.#messages;
    const crumbs = [{ id: this.#rootFolderId ?? null, name: m.pickerAllFiles }, ...this.#trail];
    const error = this.#errorCode;
    const empty =
      !this.#loading &&
      !error &&
      this.#items.length === 0 &&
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
    const placeholderCount = this.#loading
      ? this.#items.length
        ? PLACEHOLDERS_MORE
        : PLACEHOLDERS
      : 0;
    const currentFolder = this.#trail.at(-1);
    const searchPlaceholder = currentFolder
      ? formatMessage(m.pickerSearchFolder ?? "Search in {folder}", { folder: currentFolder.name })
      : m.pickerSearch;
    const count = this.#selected.size;
    const countText = count ? formatMessage(m.pickerSelectedCount, { count: String(count) }) : "";

    return html`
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
      </div>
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
              >${pickerIconTemplate("folder", this.#options.icons)}<span>${folder.name}</span></button>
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
        ?hidden=${this.#items.length === 0}
        @keydown=${(event: KeyboardEvent) => this.#onGridKey(event)}
      >
        ${repeat(
          this.#items,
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
                >${pickerIconTemplate("check", this.#options.icons)}</span><span
                  data-cl-part="picker-name"
                  title=${asset.name}
                  dir="auto"
                >${asset.name}</span></div>
            `;
          },
        )}
      </div>
      <div
        data-cl-part="picker-grid"
        data-cl-placeholder=""
        aria-hidden="true"
        ?hidden=${!this.#loading}
      >
        ${Array.from(
          { length: placeholderCount },
          () => html`
          <div data-cl-part="picker-item">
            <span data-cl-part="picker-thumb"></span>
            <span data-cl-part="picker-name">&nbsp;</span>
          </div>
        `,
        )}
      </div>
      <div data-cl-part="picker-more">
        <p data-cl-part="picker-status" role="status" data-cl-state=${error ? "error" : nothing} ?hidden=${!statusText}>${statusText}</p>
        ${
          !statusText && this.#announcement
            ? html`<span data-cl-part="sr" aria-live="polite">${this.#announcement}</span>`
            : nothing
        }
        <button
          type="button"
          data-cl-button="primary"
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
        <button
          type="button"
          data-cl-button="outline"
          ?hidden=${!this.#options.onCancel}
          @click=${() => this.#options.onCancel?.()}
        >${m.pickerCancel}</button>
        <button
          type="button"
          data-cl-button="primary"
          ?disabled=${count === 0}
          @click=${() => this.#select()}
        >${m.pickerSelect}</button>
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
    const index = this.#items.findIndex((item) => item.id === this.#active);
    if (index < 0) return;
    const columns = this.#columns();
    const last = this.#items.length - 1;
    const rtl =
      typeof getComputedStyle === "function" && getComputedStyle(grid).direction === "rtl";
    const stepH = rtl ? -1 : 1;
    const moves: Record<string, number> = {
      ArrowRight: index + stepH,
      ArrowLeft: index - stepH,
      // A layout with one row (or none measured) moves up and down one at a time.
      ArrowDown: index + (columns >= this.#items.length ? 1 : columns),
      ArrowUp: index - (columns >= this.#items.length ? 1 : columns),
      Home: 0,
      End: last,
    };
    if (event.key in moves) {
      event.preventDefault();
      const previousActive = this.#active;
      const next = Math.min(last, Math.max(0, moves[event.key]!));
      this.#active = this.#items[next]!.id;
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

/** The picker's first page, or that it's loading, until it mounts. */
export const pickerPreviewHtml = (options: Partial<MediaPickerOptions>): string =>
  new Picker(ServerRoot.element(), options as MediaPickerOptions).html();
