import { html, nothing, type TemplateResult } from "lit-html";
import { repeat } from "lit-html/directives/repeat.js";
import { createUploadController } from "../BrowserUpload";
import { extractDroppedFiles, handleFileDragOver, hasDroppedFiles } from "../DragDrop";
import { toInputAccept } from "../FileAccept";
import type { IconName } from "../Icons";
import {
  type CalmLensMessages,
  describeUploader,
  describeUploadItem,
  formatMessage,
  resolveMessages,
} from "../Messages";
import { MountedWidget, ServerRoot, type WidgetHandle, type WidgetLook } from "../MountedWidget";
import { isSafeMediaUrl } from "../SafeUrl";
import type {
  CalmLensUpload,
  UploadController,
  UploadControllerOptions,
  UploadItem,
} from "../UploadController";
import { buttonTemplate, iconTemplate, spinnerTemplate } from "../WidgetTemplates";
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
  "onAdd",
  "onRemove",
  "onReorder",
  "onError",
] as const satisfies readonly (keyof PhotoEditorOptions)[];

export interface PhotoEditorWidget extends WidgetHandle<PhotoEditorOptions> {
  /** Opens the browser's file picker. */
  openPicker(): void;
}

/** Whether the saved photos are as they were. A framework often passes an equal new array. */
const samePhotos = (a: readonly EditorPhoto[], b: readonly EditorPhoto[]) =>
  a === b || JSON.stringify(a) === JSON.stringify(b);

class PhotoEditor extends MountedWidget<PhotoEditorOptions> implements PhotoEditorWidget {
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

  constructor(root: HTMLElement, options: PhotoEditorOptions) {
    super(root, "photos", options);
    this.#controller = createUploadController<File>(this.#uploadOptions());
    this.#unsubscribe = this.#controller.subscribe(() => this.render());
  }

  override destroy(): void {
    this.#unsubscribe();
    this.#controller.clear();
    super.destroy();
  }

  openPicker(): void {
    this.root.querySelector<HTMLInputElement>('input[type="file"]')?.click();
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
    return mergeText<PhotoEditorMessages>(DEFAULT_PHOTO_EDITOR_MESSAGES, this.options.messages);
  }

  get #max(): number {
    return this.options.maxPhotos ?? 6;
  }

  /** The saved photos, in the order on screen. */
  get #photos(): readonly EditorPhoto[] {
    const { photos } = this.options;
    const order = this.#order;
    if (!order) return photos;
    return [...photos].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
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

  async #remove(photo: EditorPhoto): Promise<void> {
    if (this.#removing.has(photo.id)) return;
    const index = this.#photos.indexOf(photo);
    this.#removing.add(photo.id);
    this.#error = "";
    this.render();
    try {
      await this.options.onRemove?.(photo);
    } catch (error) {
      this.#fail(error, this.#text.removeFailed);
    }
    this.#removing.delete(photo.id);
    this.render();
    if (this.destroyed || this.root.contains(this.root.ownerDocument.activeElement)) return;
    // The button went with its photo, so the next photo's takes over, or else the add button.
    const buttons = this.root.querySelectorAll<HTMLElement>('[data-cl-action="remove"]');
    (
      buttons[Math.min(index, buttons.length - 1)] ??
      this.root.querySelector<HTMLElement>('[data-cl-part="photos-add"]')
    )?.focus();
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
    if (action) this.#focusMove(id, action);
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

  #photo(photo: EditorPhoto, index: number, total: number, text: PhotoEditorMessages) {
    const { onReorder, onRemove, disabled, icons } = this.options;
    const status = photo.status ?? "accepted";
    const number = String(index + 1);
    const note = photo.statusText ?? (status === "accepted" ? undefined : text[status]);
    const canMove = Boolean(onReorder && total > 1);
    const url = photo.url && isSafeMediaUrl(photo.url) ? photo.url : undefined;
    return html`
      <li
        data-cl-part="photos-slot"
        data-cl-photo=${photo.id}
        data-cl-status=${status}
        ?data-cl-dragging=${this.#dragged === photo.id}
        draggable=${canMove && !disabled ? "true" : nothing}
        @dragstart=${(event: DragEvent) => {
          this.#dragged = photo.id;
          event.dataTransfer?.setData("text/plain", photo.id);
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
          const id = this.#dragged;
          if (!id) return;
          event.preventDefault();
          this.#dragged = undefined;
          void this.#move(id, index);
          this.render();
        }}
      >
        ${
          url
            ? html`<img src=${url} alt=${photo.alt ?? formatMessage(text.photo, { number })} draggable="false" />`
            : html`<span data-cl-part="photos-missing">${iconTemplate("image", icons, undefined, 28)}</span>`
        }
        ${index === 0 ? html`<span data-cl-part="photos-main">${text.main}</span>` : nothing}
        ${note ? html`<p data-cl-part="photos-note">${note}</p>` : nothing}
        ${
          onRemove
            ? this.#button(
                "remove",
                formatMessage(text.remove, { number }),
                "remove",
                () => void this.#remove(photo),
                this.#removing.has(photo.id),
              )
            : nothing
        }
        ${
          canMove
            ? html`<div data-cl-part="photos-moves">
              ${this.#button("previousPage", formatMessage(text.earlier, { number }), "earlier", () => void this.#move(photo.id, index - 1), index === 0)}
              ${this.#button("nextPage", formatMessage(text.later, { number }), "later", () => void this.#move(photo.id, index + 1), index === total - 1)}
            </div>`
            : nothing
        }
      </li>
    `;
  }

  #upload(item: UploadItem<File>, messages: CalmLensMessages, text: PhotoEditorMessages) {
    const view = describeUploadItem(item, messages, this.options.icons);
    const refused = view.outcome === "rejected";
    return html`
      <li data-cl-part="photos-slot" data-cl-status=${refused ? "refused" : "checking"}>
        ${item.previewUrl ? html`<img src=${item.previewUrl} alt=${item.file.name} />` : nothing}
        ${view.busy ? html`<span data-cl-part="photos-busy">${spinnerTemplate(this.options.icons)}</span>` : nothing}
        <div data-cl-part="photos-note" role="status">
          <p>${refused || view.busy ? view.message : text.checking}</p>
          ${
            refused && view.canRetry
              ? buttonTemplate({
                  label: text.retry,
                  small: true,
                  onClick: () => this.#controller.retry(item.key),
                })
              : nothing
          }
        </div>
        ${this.#button("remove", view.removeLabel, "cancel", () => this.#controller.remove(item.key))}
      </li>
    `;
  }

  protected template(): TemplateResult {
    const { label, disabled, accept, maxFileSize, maxFileSizeInBytes = maxFileSize } = this.options;
    const text = this.#text;
    const messages = resolveMessages(this.options.messages as Partial<CalmLensMessages>);
    const photos = this.#photos;
    const snapshot = this.#controller.getSnapshot();
    const free = Math.max(0, this.#max - photos.length - snapshot.items.length);
    const { notice } = describeUploader(snapshot, { multiple: true, maxFileSizeInBytes }, messages);
    const problem = this.#error || notice;
    return html`
      <ul
        data-cl-part="photos-list"
        aria-label=${label ?? text.label}
        @dragover=${(event: DragEvent) => handleFileDragOver(event, disabled || free === 0)}
        @drop=${(event: DragEvent) => {
          if (!hasDroppedFiles(event.dataTransfer)) return;
          event.preventDefault();
          const { files, hasDirectory } = extractDroppedFiles(event.dataTransfer);
          this.#add(files, hasDirectory);
        }}
      >
        ${repeat(
          photos,
          (photo) => photo.id,
          (photo, index) => this.#photo(photo, index, photos.length, text),
        )}
        ${repeat(
          snapshot.items,
          (item) => item.key,
          (item) => this.#upload(item, messages, text),
        )}
        ${Array.from({ length: free }, (_, index) =>
          index === 0
            ? html`<li data-cl-part="photos-slot" data-cl-empty>
                <button
                  type="button"
                  data-cl-part="photos-add"
                  ?disabled=${Boolean(disabled)}
                  @click=${() => this.openPicker()}
                >
                  ${iconTemplate("zoomIn", this.options.icons, undefined, 24)}
                  <span>${photos.length + snapshot.items.length === 0 ? text.addMain : text.add}</span>
                </button>
              </li>`
            : html`<li data-cl-part="photos-slot" data-cl-empty aria-hidden="true"></li>`,
        )}
      </ul>
      <input
        type="file"
        accept=${toInputAccept(accept) ?? "image/*"}
        multiple
        hidden
        tabindex="-1"
        @change=${(event: Event) => {
          const input = event.currentTarget as HTMLInputElement;
          const files = [...(input.files ?? [])];
          input.value = "";
          this.#add(files);
        }}
      />
      ${problem ? html`<p data-cl-part="photos-error" role="alert">${problem}</p>` : nothing}
      <p data-cl-part="sr" role="status">${this.#announcement}</p>
    `;
  }
}

/** A profile's photos: add, remove and reorder them, with each one checked as it uploads. */
export const createPhotoEditor = (
  root: HTMLElement,
  options: PhotoEditorOptions,
): PhotoEditorWidget => new PhotoEditor(root, options).mount();

/** The photos as the editor first shows them, until it mounts. */
export const renderPhotoEditorPreview = (options: PhotoEditorOptions): string =>
  new PhotoEditor(ServerRoot.element(), options).html();
