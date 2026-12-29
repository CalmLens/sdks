import { html, nothing, type TemplateResult } from "lit-html";
import { repeat } from "lit-html/directives/repeat.js";
import { createUploadController } from "../BrowserUpload";
import { extractDroppedFiles, handleFileDragOver, hasDroppedFiles } from "../DragDrop";
import { toInputAccept } from "../FileAccept";
import type { IconName } from "../Icons";
import { resolveLocaleMessages } from "../Locale";
import {
  type CalmLensMessages,
  describeUploader,
  describeUploadItem,
  formatMessage,
  resolveMessages,
} from "../Messages";
import {
  MountedWidget,
  type PiecesPreview,
  ServerRoot,
  type WidgetHandle,
  type WidgetLook,
} from "../MountedWidget";
import { onceDrawn, type PieceLayout } from "../Pieces";
import { isSafeMediaUrl } from "../SafeUrl";
import type {
  CalmLensUpload,
  UploadController,
  UploadControllerOptions,
  UploadItem,
} from "../UploadController";
import { buttonTemplate, errorTemplate, iconTemplate, spinnerTemplate } from "../WidgetTemplates";
import { errorText, mergeText } from "../WidgetText";
import { DEFAULT_PHOTO_EDITOR_MESSAGES, type PhotoEditorMessages } from "./Messages";
import type { EditorPhotoStatus } from "./State";

export interface EditorPhoto {
  /** Your ID for the photo. Use its asset ID, so an upload is replaced by the saved photo. */
  id: string;
  /** Leave it out for a photo that can't be delivered. */
  url?: string;
  alt?: string;
  /** Defaults to `accepted`. */
  status?: EditorPhotoStatus;
  /** Your own note in place of the usual one for its status. */
  statusText?: string;
}

type UploadOptions = Pick<
  UploadControllerOptions<File>,
  | "projectId"
  | "uploaderId"
  | "upload"
  | "checkStatus"
  | "token"
  | "getToken"
  | "tokenUrl"
  | "accept"
  | "maxFileSizeInBytes"
  | "maxFileSize"
  | "decisionTimeoutMs"
  | "baseUrl"
  | "cdnBaseUrl"
  | "humanCheck"
  | "createClient"
  | "checkUpload"
>;

export interface PhotoEditorOptions extends WidgetLook, UploadOptions {
  /** The saved photos, in order. The first is the main photo. */
  photos: readonly EditorPhoto[];
  /** How many photos there can be. Defaults to 6. */
  maxPhotos?: number;
  /** Accessible name of the list of photos. */
  label?: string;
  disabled?: boolean;
  /** The editor's text, and any of the uploader's, such as `face-detection/too-few`. */
  messages?: Partial<PhotoEditorMessages & CalmLensMessages>;
  /**
   * An upload finished and wasn't refused. Save it, then pass it in `photos`. Its `status` can
   * still be `pending`.
   */
  onAdd?: (upload: CalmLensUpload<File>) => void | Promise<void>;
  onRemove?: (photo: EditorPhoto) => void | Promise<void>;
  /** Saves a new order. An error puts the old one back and shows its message. */
  onReorder?: (ids: string[]) => void | Promise<void>;
  onError?: (error: unknown) => void;
}

export const PHOTO_EDITOR_OPTION_NAMES = [
  "photos",
  "maxPhotos",
  "label",
  "disabled",
  "messages",
  "projectId",
  "uploaderId",
  "upload",
  "checkStatus",
  "token",
  "getToken",
  "tokenUrl",
  "accept",
  "maxFileSizeInBytes",
  "maxFileSize",
  "decisionTimeoutMs",
  "baseUrl",
  "cdnBaseUrl",
  "humanCheck",
  "createClient",
  "checkUpload",
  "theme",
  "font",
  "icons",
  "classNames",
  "locale",
  "onAdd",
  "onRemove",
  "onReorder",
  "onError",
] as const satisfies readonly (keyof PhotoEditorOptions)[];

/** A saved photo, or one on its way. */
export interface PhotoEditorItem {
  /** The photo's ID, or the upload's `key`. */
  id: string;
  /** The saved photo, as you gave it. */
  photo?: EditorPhoto;
  /** The upload, until its photo is saved. */
  upload?: UploadItem<File>;
  status: EditorPhotoStatus;
  /** Where to show it from. A photo that can't be delivered has none. */
  url?: string;
  /** What to say about it, such as why it was refused. */
  note?: string;
  /** Whether it's uploading, being checked or being removed. */
  busy: boolean;
  /** Whether `retry` can upload it again. */
  canRetry: boolean;
}

/** What the photo editor shows, for a layout of your own. */
export interface PhotoEditorState {
  /** The saved photos, in the order on screen, then those on their way. */
  items: readonly PhotoEditorItem[];
  /** How many more photos there's room for. */
  free: number;
  /** Why the last change couldn't be made. */
  error?: string;
}

export interface PhotoEditorWidget extends WidgetHandle<PhotoEditorOptions> {
  /** Opens the browser's file picker. */
  openPicker(): void;
  readonly state: PhotoEditorState;
  /** Uploads files, such as ones dropped elsewhere on the page. */
  addFiles(files: Iterable<File>): void;
  /** Removes a saved photo with `onRemove`, or cancels an upload. */
  remove(item: PhotoEditorItem): Promise<void>;
  /** Moves a saved photo to a place in the order, from 0, and saves it with `onReorder`. */
  move(item: PhotoEditorItem, to: number): Promise<void>;
  /** Tries an upload again. */
  retry(item: PhotoEditorItem): void;
}

/** Whether the saved photos are as they were. A framework often passes an equal new array. */
const samePhotos = (a: readonly EditorPhoto[], b: readonly EditorPhoto[]) =>
  a === b || JSON.stringify(a) === JSON.stringify(b);

class PhotoEditor
  extends MountedWidget<PhotoEditorOptions, PhotoEditorState>
  implements PhotoEditorWidget
{
  readonly #controller: UploadController<File>;
  readonly #unsubscribe: () => void;
  /** Uploads your code has saved, shown until `photos` has them. */
  readonly #saved = new Set<string>();
  readonly #removing = new Set<string>();
  /** The order on screen while a move is being saved. */
  #order: string[] | undefined;
  #dragged: string | undefined;
  #error = "";
  #announcement = "";

  constructor(root: HTMLElement, options: PhotoEditorOptions, layout?: PieceLayout) {
    super(root, "photos", options, layout);
    this.#controller = createUploadController<File>(this.#uploadOptions());
    this.#unsubscribe = this.#controller.subscribe(() => this.render());
  }

  override destroy(): void {
    this.#unsubscribe();
    this.#controller.clear();
    super.destroy();
  }

  openPicker(): void {
    if (!this.layout) {
      this.root.querySelector<HTMLInputElement>('input[type="file"]')?.click();
      return;
    }
    // The app's layout has no input of its own to open.
    const input = this.root.ownerDocument.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.accept = this.#accept;
    input.addEventListener("change", this.#onChoose);
    input.click();
  }

  addFiles(files: Iterable<File>): void {
    this.#add([...files]);
  }

  async remove({ id, photo }: PhotoEditorItem): Promise<void> {
    if (this.options.disabled) return;
    if (photo) await this.#remove(id);
    else this.#controller.remove(id);
  }

  async move({ id, photo }: PhotoEditorItem, to: number): Promise<void> {
    if (photo && this.options.onReorder && !this.options.disabled) await this.#move(id, to);
  }

  retry({ id, upload }: PhotoEditorItem): void {
    if (upload) this.#controller.retry(id);
  }

  protected override optionsChanged(previous: PhotoEditorOptions): void {
    if (!samePhotos(this.options.photos, previous.photos)) {
      this.#order = undefined;
      for (const key of this.#saved) this.#drop(key);
      const ids = new Set(this.options.photos.map(({ id }) => id));
      for (const { key, assetId } of this.#controller.getSnapshot().items)
        if (assetId && ids.has(assetId)) this.#controller.remove(key);
    }
    this.#controller.setOptions(this.#uploadOptions());
  }

  get #text(): PhotoEditorMessages {
    return mergeText<PhotoEditorMessages>(
      DEFAULT_PHOTO_EDITOR_MESSAGES,
      resolveLocaleMessages("photos", this.options.locale, this.options.messages),
    );
  }

  get #messages(): CalmLensMessages {
    return resolveMessages(
      resolveLocaleMessages(
        "uploader",
        this.options.locale,
        this.options.messages as Partial<CalmLensMessages>,
      ),
    );
  }

  get #max(): number {
    return this.options.maxPhotos ?? 6;
  }

  get #accept(): string {
    return toInputAccept(this.options.accept) ?? "image/*";
  }

  /** The saved photos, in the order on screen. */
  get #photos(): readonly EditorPhoto[] {
    const { photos } = this.options;
    const order = this.#order;
    if (!order) return photos;
    return [...photos].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  }

  get #uploads(): readonly UploadItem<File>[] {
    return this.#controller.getSnapshot().items;
  }

  get #free(): number {
    return Math.max(0, this.#max - this.#photos.length - this.#uploads.length);
  }

  get #problem(): string | undefined {
    const { maxFileSize, maxFileSizeInBytes = maxFileSize } = this.options;
    const snapshot = this.#controller.getSnapshot();
    const { notice } = describeUploader(
      snapshot,
      { multiple: true, maxFileSizeInBytes },
      this.#messages,
    );
    return this.#error || notice;
  }

  #uploadOptions(): UploadControllerOptions<File> {
    const o = this.options;
    return {
      projectId: o.projectId,
      uploaderId: o.uploaderId,
      upload: o.upload,
      checkStatus: o.checkStatus,
      token: o.token,
      getToken: o.getToken,
      tokenUrl: o.tokenUrl,
      accept: o.accept ?? "image/*",
      maxFileSizeInBytes: o.maxFileSizeInBytes ?? o.maxFileSize,
      decisionTimeoutMs: o.decisionTimeoutMs,
      baseUrl: o.baseUrl,
      cdnBaseUrl: o.cdnBaseUrl,
      humanCheck: o.humanCheck,
      createClient: o.createClient,
      checkUpload: o.checkUpload,
      messages: o.messages,
      multiple: true,
      maxFiles: Math.max(1, this.#max - o.photos.length),
      element: () => this.root,
      onUploaded: (upload) => void this.#save(upload),
    };
  }

  #drop(key: string): void {
    this.#saved.delete(key);
    this.#controller.remove(key);
  }

  #fail(error: unknown, text: string): void {
    this.#error = errorText(error, text);
    this.options.onError?.(error);
  }

  async #save(upload: CalmLensUpload<File>): Promise<void> {
    const key = this.#controller
      .getSnapshot()
      .items.find(({ assetId }) => assetId === upload.assetId)?.key;
    const { photos } = this.options;
    try {
      await this.options.onAdd?.(upload);
      if (!key) return;
      if (!samePhotos(this.options.photos, photos)) this.#drop(key);
      else this.#saved.add(key);
    } catch (error) {
      if (key) this.#controller.remove(key);
      this.#fail(error, this.#text.saveFailed);
    }
    this.render();
  }

  async #remove(id: string): Promise<void> {
    const index = this.#photos.findIndex((photo) => photo.id === id);
    const photo = this.#photos[index];
    if (!photo || !this.options.onRemove || this.#removing.has(id)) return;
    this.#removing.add(id);
    this.#error = "";
    this.render();
    try {
      await this.options.onRemove(photo);
    } catch (error) {
      this.#fail(error, this.#text.removeFailed);
    }
    this.#removing.delete(id);
    this.render();
    onceDrawn(this.layout, () => {
      if (this.destroyed || this.root.contains(this.root.ownerDocument.activeElement)) return;
      // The button went with its photo, so the next photo's takes over, or else the add button.
      const buttons = this.root.querySelectorAll<HTMLElement>('[data-cl-action="remove"]');
      (buttons[Math.min(index, buttons.length - 1)] ?? this.parts("photos-add")[0])?.focus();
    });
  }

  async #move(id: string, to: number): Promise<void> {
    const ids = this.#photos.map((photo) => photo.id);
    const from = ids.indexOf(id);
    if (from === -1 || to < 0 || to >= ids.length || from === to) return;
    ids.splice(to, 0, ...ids.splice(from, 1));
    this.#order = ids;
    this.#error = "";
    this.#announcement = formatMessage(this.#text.moved, {
      number: String(to + 1),
      total: String(ids.length),
    });
    const action = (this.root.ownerDocument.activeElement as HTMLElement | null)?.dataset.clAction;
    this.render();
    if (action) onceDrawn(this.layout, () => this.#focusMove(id, action));
    try {
      await this.options.onReorder?.(ids);
    } catch (error) {
      if (this.#order === ids) this.#order = undefined;
      this.#fail(error, this.#text.moveFailed);
      this.render();
    }
  }

  /** Moving a photo takes its buttons out of the page for a moment, which loses the focus. */
  #focusMove(id: string, action: string): void {
    const slots = this.root.querySelectorAll<HTMLElement>("[data-cl-photo]");
    const slot = [...slots].find(({ dataset }) => dataset.clPhoto === id);
    const button =
      slot?.querySelector<HTMLElement>(`[data-cl-action="${action}"]:not(:disabled)`) ??
      slot?.querySelector<HTMLElement>(
        '[data-cl-action="earlier"]:not(:disabled), [data-cl-action="later"]:not(:disabled)',
      );
    button?.focus();
  }

  #add(files: File[], hasDirectory = false): void {
    if (this.options.disabled) return;
    this.#error = "";
    if (files.length > 0 || hasDirectory)
      this.#controller.addFiles(files, hasDirectory ? { code: "file/directory" } : undefined);
  }

  readonly #onChoose = (event: Event) => {
    const input = event.currentTarget as HTMLInputElement;
    const files = [...(input.files ?? [])];
    input.value = "";
    this.#add(files);
  };

  #photoItem(photo: EditorPhoto): PhotoEditorItem {
    const { id, status = "accepted", url } = photo;
    return {
      id,
      photo,
      status,
      url: url && isSafeMediaUrl(url) ? url : undefined,
      note: photo.statusText ?? (status === "accepted" ? undefined : this.#text[status]),
      busy: this.#removing.has(id),
      canRetry: false,
    };
  }

  #uploadItem(upload: UploadItem<File>): PhotoEditorItem {
    const { message, outcome, busy, canRetry } = describeUploadItem(upload, this.#messages);
    const refused = outcome === "rejected";
    return {
      id: upload.key,
      upload,
      status: refused ? "refused" : "checking",
      url: upload.previewUrl,
      note: refused || busy ? message : this.#text.checking,
      busy,
      canRetry: refused && canRetry,
    };
  }

  /** What an item is now, or nothing once it has gone. */
  #current({ id, photo }: PhotoEditorItem): PhotoEditorItem | undefined {
    if (photo) {
      const saved = this.#photos.find((other) => other.id === id);
      return saved && this.#photoItem(saved);
    }
    const upload = this.#uploads.find(({ key }) => key === id);
    return upload && this.#uploadItem(upload);
  }

  /** A saved photo's place, or -1 for one on its way. */
  #indexOf({ id, photo }: PhotoEditorItem): number {
    return photo ? this.#photos.findIndex((other) => other.id === id) : -1;
  }

  #button(
    icon: IconName,
    label: string,
    action: string,
    onClick: () => void,
    disabled = false,
  ): TemplateResult {
    return html`<button
      type="button"
      data-cl-part="photos-action"
      data-cl-action=${action}
      aria-label=${label}
      title=${label}
      ?disabled=${disabled || Boolean(this.options.disabled)}
      @click=${onClick}
    >${iconTemplate(icon, this.options.icons)}</button>`;
  }

  #image(item: PhotoEditorItem): TemplateResult | typeof nothing {
    const { photo, upload, url } = item;
    if (upload) return url ? html`<img src=${url} alt=${upload.file.name} />` : nothing;
    const number = String(this.#indexOf(item) + 1);
    return url
      ? html`<img src=${url} alt=${photo?.alt ?? formatMessage(this.#text.photo, { number })} draggable="false" />`
      : html`<span data-cl-part="photos-missing">${iconTemplate("image", this.options.icons, undefined, 28)}</span>`;
  }

  #main(item: PhotoEditorItem): TemplateResult | typeof nothing {
    return this.#indexOf(item) === 0
      ? html`<span data-cl-part="photos-main">${this.#text.main}</span>`
      : nothing;
  }

  #note(item: PhotoEditorItem): TemplateResult | typeof nothing {
    const { upload, note, canRetry } = item;
    if (!upload) return note ? html`<p data-cl-part="photos-note">${note}</p>` : nothing;
    return html`<div data-cl-part="photos-note" role="status">
      <p>${note}</p>
      ${
        canRetry
          ? buttonTemplate({
              label: this.#text.retry,
              small: true,
              onClick: () => this.retry(item),
            })
          : nothing
      }
    </div>`;
  }

  #removeButton(item: PhotoEditorItem): TemplateResult | typeof nothing {
    const { upload, busy } = item;
    const remove = () => void this.remove(item);
    if (upload) {
      const { removeLabel } = describeUploadItem(upload, this.#messages);
      return this.#button("remove", removeLabel, "cancel", remove);
    }
    const number = String(this.#indexOf(item) + 1);
    return this.options.onRemove
      ? this.#button("remove", formatMessage(this.#text.remove, { number }), "remove", remove, busy)
      : nothing;
  }

  #canMove({ photo }: PhotoEditorItem): boolean {
    return Boolean(photo && this.options.onReorder && this.#photos.length > 1);
  }

  #moveButton(item: PhotoEditorItem, action: "earlier" | "later"): TemplateResult | typeof nothing {
    if (!this.#canMove(item)) return nothing;
    const index = this.#indexOf(item);
    const to = action === "earlier" ? index - 1 : index + 1;
    return this.#button(
      action === "earlier" ? "previousPage" : "nextPage",
      formatMessage(this.#text[action], { number: String(index + 1) }),
      action,
      () => void this.move(item, to),
      to < 0 || to >= this.#photos.length,
    );
  }

  #item(item: PhotoEditorItem): TemplateResult {
    return item.upload ? this.#uploadSlot(item) : this.#photoSlot(item);
  }

  #photoSlot(item: PhotoEditorItem): TemplateResult {
    const { id, status } = item;
    const canMove = this.#canMove(item);
    return html`
      <li
        data-cl-part="photos-slot"
        data-cl-photo=${id}
        data-cl-status=${status}
        ?data-cl-dragging=${this.#dragged === id}
        draggable=${canMove && !this.options.disabled ? "true" : nothing}
        @dragstart=${(event: DragEvent) => {
          this.#dragged = id;
          event.dataTransfer?.setData("text/plain", id);
          this.render();
        }}
        @dragend=${() => {
          this.#dragged = undefined;
          this.render();
        }}
        @dragover=${(event: DragEvent) => {
          if (this.#dragged) event.preventDefault();
        }}
        @drop=${(event: DragEvent) => {
          const dragged = this.#dragged;
          if (!dragged) return;
          event.preventDefault();
          this.#dragged = undefined;
          void this.#move(dragged, this.#indexOf(item));
          this.render();
        }}
      >
        ${this.#image(item)}
        ${this.#main(item)}
        ${this.#note(item)}
        ${this.#removeButton(item)}
        ${
          canMove
            ? html`<div data-cl-part="photos-moves">
              ${this.#moveButton(item, "earlier")}
              ${this.#moveButton(item, "later")}
            </div>`
            : nothing
        }
      </li>
    `;
  }

  #uploadSlot(item: PhotoEditorItem): TemplateResult {
    return html`
      <li data-cl-part="photos-slot" data-cl-status=${item.status}>
        ${this.#image(item)}
        ${item.busy ? html`<span data-cl-part="photos-busy">${spinnerTemplate(this.options.icons)}</span>` : nothing}
        ${this.#note(item)}
        ${this.#removeButton(item)}
      </li>
    `;
  }

  #addTemplate(): TemplateResult | typeof nothing {
    if (this.#free === 0) return nothing;
    const text = this.#text;
    return html`<button
      type="button"
      data-cl-part="photos-add"
      ?disabled=${Boolean(this.options.disabled)}
      @click=${() => this.openPicker()}
    >
      ${iconTemplate("zoomIn", this.options.icons, undefined, 24)}
      <span>${this.#photos.length + this.#uploads.length === 0 ? text.addMain : text.add}</span>
    </button>`;
  }

  #listTemplate(): TemplateResult {
    const { label, disabled } = this.options;
    const free = this.#free;
    return html`
      <ul
        data-cl-part="photos-list"
        aria-label=${label ?? this.#text.label}
        @dragover=${(event: DragEvent) => handleFileDragOver(event, disabled || free === 0)}
        @drop=${(event: DragEvent) => {
          if (!hasDroppedFiles(event.dataTransfer)) return;
          event.preventDefault();
          const { files, hasDirectory } = extractDroppedFiles(event.dataTransfer);
          this.#add(files, hasDirectory);
        }}
      >
        ${repeat(
          this.#photos,
          (photo) => photo.id,
          (photo) => this.#item(this.#photoItem(photo)),
        )}
        ${repeat(
          this.#uploads,
          (upload) => upload.key,
          (upload) => this.#item(this.#uploadItem(upload)),
        )}
        ${Array.from({ length: free }, (_, index) =>
          index === 0
            ? html`<li data-cl-part="photos-slot" data-cl-empty>${this.#addTemplate()}</li>`
            : html`<li data-cl-part="photos-slot" data-cl-empty aria-hidden="true"></li>`,
        )}
      </ul>
    `;
  }

  #errorTemplate(): TemplateResult | typeof nothing {
    return errorTemplate({ part: "photos-error", message: this.#problem });
  }

  #announcementTemplate(): TemplateResult {
    return html`<p data-cl-part="sr" role="status">${this.#announcement}</p>`;
  }

  protected template(): TemplateResult {
    return html`
      ${this.#listTemplate()}
      <input
        type="file"
        accept=${this.#accept}
        multiple
        hidden
        tabindex="-1"
        @change=${this.#onChoose}
      />
      ${this.#errorTemplate()}
      ${this.#announcementTemplate()}
    `;
  }

  protected override piece(name: string, key?: unknown): TemplateResult | typeof nothing {
    switch (name) {
      case "list":
        return this.#listTemplate();
      case "add":
        return this.#addTemplate();
      case "error":
        return this.#errorTemplate();
      case "announcement":
        return this.#announcementTemplate();
    }
    const item = this.#current(key as PhotoEditorItem);
    if (!item) return nothing;
    switch (name) {
      case "item":
        return this.#item(item);
      case "item-image":
        return this.#image(item);
      case "item-status":
        return this.#note(item);
      case "main":
        return this.#main(item);
      case "remove":
        return this.#removeButton(item);
      case "earlier":
      case "later":
        return this.#moveButton(item, name);
      default:
        return nothing;
    }
  }

  protected override snapshot(): PhotoEditorState {
    return {
      items: [
        ...this.#photos.map((photo) => this.#photoItem(photo)),
        ...this.#uploads.map((upload) => this.#uploadItem(upload)),
      ],
      free: this.#free,
      error: this.#problem,
    };
  }
}

/** A profile's photos: add, remove and reorder them, with each one checked as it uploads. */
export const createPhotoEditor = (
  root: HTMLElement,
  options: PhotoEditorOptions,
  layout?: PieceLayout,
): PhotoEditorWidget => new PhotoEditor(root, options, layout).mount();

/** The photos as the editor first shows them, until it mounts. */
export const renderPhotoEditorPreview = (options: PhotoEditorOptions): string =>
  new PhotoEditor(ServerRoot.element(), options).html();

/** The editor's parts as they're first shown, for a layout of the app's own. */
export const photoEditorPieces = (options: PhotoEditorOptions): PiecesPreview<PhotoEditorState> =>
  new PhotoEditor(ServerRoot.element(), options).pieces();
