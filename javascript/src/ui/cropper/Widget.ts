// Chooses what part of an image to keep. Every binding mounts this one.

import { html, type TemplateResult } from "lit-html";
import { pageDraw } from "../Dom";
import { type CalmLensMessages, resolveMessages } from "../Messages";
import { MountedWidget, ServerRoot, type WidgetHandle, type WidgetLook } from "../MountedWidget";
import { isSafeMediaUrl } from "../SafeUrl";
import { serverDraw } from "../ServerHtml";
import type { CropOptions } from "../UploadController";
import type { ImageCrop, Size } from "./CropArea";
import { type CropPanel, createCropPanel, loadCropImage } from "./Panel";
import { createCropTools, getCropChoices } from "./Tools";

export interface CropperOptions extends WidgetLook, Pick<CropOptions, "aspectRatio" | "shapes"> {
  /** The image's URL. */
  src: string;
  /** The image's full size, when `src` is a smaller copy of it, so crops are in its own pixels. */
  imageSize?: Size;
  /** The crop to show. Without one, it starts with as much of the image as it can keep. */
  value?: ImageCrop | null;
  /** The crop changed, while it's dragged too. `cropTransform` makes a CDN transform of it. */
  onChange?: (crop: ImageCrop) => void;
  /** Names the cropper for screen readers. */
  label?: string;
  disabled?: boolean;
  messages?: Partial<CalmLensMessages>;
}

export const CROPPER_OPTION_NAMES = [
  "src",
  "imageSize",
  "value",
  "aspectRatio",
  "shapes",
  "label",
  "disabled",
  "messages",
  "theme",
  "font",
  "icons",
  "onChange",
] as const satisfies readonly (keyof CropperOptions)[];

export interface CropperWidget extends WidgetHandle<CropperOptions> {
  /** The crop as it is now, or `undefined` until the image has loaded. */
  getCrop(): ImageCrop | undefined;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The options the controls are made from. */
const structure = (o: CropperOptions) => [
  o.imageSize,
  o.aspectRatio,
  o.shapes,
  o.label,
  o.disabled,
  o.messages,
  o.icons,
];

class Cropper extends MountedWidget<CropperOptions> implements CropperWidget {
  #image: HTMLImageElement | undefined;
  #panel: CropPanel | undefined;
  #failed = false;
  #loads = 0;
  /** Crops the app was told of and hasn't passed back yet: it can be a few behind a drag. */
  readonly #sent = new Set<string>();

  constructor(root: HTMLElement, options: CropperOptions) {
    super(root, "cropper", options);
  }

  override mount(): this {
    super.mount();
    void this.#load();
    return this;
  }

  override destroy(): void {
    this.#panel?.stop();
    super.destroy();
  }

  getCrop(): ImageCrop | undefined {
    return this.#panel?.crop;
  }

  protected override optionsChanged(previous: CropperOptions): void {
    const { src, value } = this.options;
    if (src !== previous.src) void this.#load();
    else if (!same(structure(this.options), structure(previous))) this.#build(this.getCrop());
    if (same(value, previous.value)) return;
    if (same(value, this.getCrop())) this.#sent.clear();
    else if (!this.#sent.has(JSON.stringify(value))) this.#panel?.set(value ?? undefined);
  }

  async #load(): Promise<void> {
    const load = ++this.#loads;
    this.#panel?.stop();
    this.#panel = undefined;
    this.#image = undefined;
    this.#failed = false;
    const { src } = this.options;
    const image = isSafeMediaUrl(src) ? await loadCropImage(src) : undefined;
    if (load !== this.#loads || this.destroyed) return;
    this.#image = image;
    this.#failed = !image;
    this.#build(this.options.value ?? undefined);
    this.render();
  }

  #build(crop: ImageCrop | undefined): void {
    const image = this.#image;
    if (!image) return;
    this.#panel?.stop();
    const { imageSize, aspectRatio, shapes, label, disabled, icons, messages } = this.options;
    this.#panel = createCropPanel({
      image,
      natural: imageSize ?? { width: image.naturalWidth, height: image.naturalHeight },
      aspectRatio,
      shapes,
      label,
      disabled,
      icons,
      messages: resolveMessages(messages),
      onChange: (next) => {
        this.#sent.add(JSON.stringify(next));
        this.options.onChange?.(next);
      },
    });
    this.#panel.set(crop);
  }

  protected override render(): void {
    super.render();
    this.#panel?.start();
  }

  protected template(): TemplateResult {
    if (this.#panel) return html`${this.#panel.element}`;
    const { src, messages, imageSize, icons } = this.options;
    if (this.#failed || !isSafeMediaUrl(src))
      return html`<p data-cl-part="crop-failed" role="status">${resolveMessages(messages).cropFailed}</p>`;
    const text = resolveMessages(messages);
    const tools = createCropTools(this.server ? serverDraw : pageDraw, {
      choices: getCropChoices(this.options, text, imageSize),
      messages: text,
      icons,
    });
    return html`<div data-cl-part="crop" inert>
      <div data-cl-part="crop-frame" data-cl-waiting>
        <img data-cl-part="crop-image" src=${src} alt="" />
      </div>
      ${tools.element}
    </div>`;
  }
}

/** Makes an element the controls that choose what part of an image to keep. */
export const createCropper = (root: HTMLElement, options: CropperOptions): CropperWidget =>
  new Cropper(root, options).mount();

/** The image as the cropper first shows it, for a server to send. */
export const renderCropperPreview = (options: CropperOptions): string =>
  new Cropper(ServerRoot.element(), options).html();
