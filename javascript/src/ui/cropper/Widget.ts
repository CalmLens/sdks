// Chooses what part of an image to keep. Every binding mounts this one.

import { html, nothing, type TemplateResult } from "lit-html";
import { pageDraw } from "../Dom";
import { resolveLocaleMessages } from "../Locale";
import { type CalmLensMessages, resolveMessages } from "../Messages";
import {
  MountedWidget,
  type PiecesPreview,
  ServerRoot,
  type WidgetHandle,
  type WidgetLook,
} from "../MountedWidget";
import type { PieceLayout } from "../Pieces";
import { isSafeMediaUrl } from "../SafeUrl";
import { serverDraw } from "../ServerHtml";
import { asTemplate, eventAttributes, templateDraw } from "../TemplateDraw";
import type { CropOptions } from "../UploadController";
import type { ImageCrop, Shape, Size } from "./CropArea";
import {
  type CropControls,
  type CropPanel,
  createCropControls,
  createCropPanel,
  loadCropImage,
} from "./Panel";
import { createCropFrame, createCropTools, getCropChoices } from "./Tools";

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
  "classNames",
  "locale",
  "onChange",
  "onError",
] as const satisfies readonly (keyof CropperOptions)[];

/** A shape and proportions that can be chosen. */
export interface CropShapeChoice {
  id: string;
  label: string;
  shape: Shape;
  /** Width divided by height, or none for any proportions. */
  aspectRatio?: number;
  selected: boolean;
}

/** What the cropper shows, for a layout of your own. */
export interface CropperWidgetState {
  status: "loading" | "ready" | "failed";
  /** The crop as it is now, once the image has loaded. */
  crop?: ImageCrop;
  /** What `shapes` and `aspectRatio` leave to choose from. */
  shapes: readonly CropShapeChoice[];
  /** From 1 to 5. */
  zoom: number;
  /** Whether there's anything to reset. */
  changed: boolean;
}

export interface CropperWidget extends WidgetHandle<CropperOptions> {
  /** The crop as it is now, or `undefined` until the image has loaded. */
  getCrop(): ImageCrop | undefined;
  readonly state: CropperWidgetState;
  setShape(choice: CropShapeChoice): void;
  /** Turns the image a quarter clockwise. */
  rotate(): void;
  /** Mirrors the image left to right. */
  flip(): void;
  /** Zooms into what is selected. */
  setZoom(zoom: number): void;
  reset(): void;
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

const choiceId = (shape: Shape, ratio?: number) => `${shape} ${ratio ?? "free"}`;

class Cropper extends MountedWidget<CropperOptions, CropperWidgetState> implements CropperWidget {
  #image: HTMLImageElement | undefined;
  #controls: CropControls | undefined;
  /** The controls in the cropper's own layout, when it has that. */
  #panel: CropPanel | undefined;
  #failed = false;
  #loads = 0;
  /** Crops the app was told of and hasn't passed back yet: it can be a few behind a drag. */
  readonly #sent = new Set<string>();

  constructor(root: HTMLElement, options: CropperOptions, layout?: PieceLayout) {
    super(root, "cropper", options, layout);
  }

  override mount(): this {
    super.mount();
    void this.#load();
    return this;
  }

  override destroy(): void {
    this.#controls?.stop();
    super.destroy();
  }

  getCrop(): ImageCrop | undefined {
    return this.#controls?.crop;
  }

  /** The controls, while they can be used. */
  get #enabled(): CropControls | undefined {
    return this.options.disabled ? undefined : this.#controls;
  }

  setShape({ id }: CropShapeChoice): void {
    const choice = this.#choices.findIndex(({ shape, ratio }) => choiceId(shape, ratio) === id);
    if (choice >= 0) this.#enabled?.actions.choose(choice);
  }

  rotate(): void {
    this.#enabled?.actions.rotate();
  }

  flip(): void {
    this.#enabled?.actions.mirror();
  }

  setZoom(zoom: number): void {
    this.#enabled?.actions.zoomTo(zoom);
  }

  reset(): void {
    this.#enabled?.reset();
  }

  protected override optionsChanged(previous: CropperOptions): void {
    const { src, value } = this.options;
    if (src !== previous.src) void this.#load();
    else if (!same(structure(this.options), structure(previous))) this.#build(this.getCrop());
    if (same(value, previous.value)) return;
    if (same(value, this.getCrop())) this.#sent.clear();
    else if (!this.#sent.has(JSON.stringify(value))) this.#controls?.set(value ?? undefined);
  }

  async #load(): Promise<void> {
    const load = ++this.#loads;
    this.#controls?.stop();
    this.#controls = undefined;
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
    this.#controls?.stop();
    const { imageSize, aspectRatio, shapes, label, disabled, icons, messages } = this.options;
    const options = {
      image,
      natural: imageSize ?? { width: image.naturalWidth, height: image.naturalHeight },
      aspectRatio,
      shapes,
      disabled,
      messages: resolveMessages(messages),
      onChange: (next: ImageCrop) => {
        this.#sent.add(JSON.stringify(next));
        this.options.onChange?.(next);
      },
    };
    this.#panel = this.layout ? undefined : createCropPanel({ ...options, label, icons });
    this.#controls =
      this.#panel ?? createCropControls({ ...options, onDraw: () => super.render() });
    this.#controls.set(crop);
  }

  protected override render(): void {
    // In a layout of the app's own, the controls draw the pieces.
    if (!this.layout || !this.#controls) super.render();
    this.#controls?.start();
  }

  get #text(): CalmLensMessages {
    return resolveMessages(
      resolveLocaleMessages("uploader", this.options.locale, this.options.messages),
    );
  }

  get #choices() {
    return (
      this.#controls?.choices ?? getCropChoices(this.options, this.#text, this.options.imageSize)
    );
  }

  get #cannotShow(): boolean {
    return this.#failed || !isSafeMediaUrl(this.options.src);
  }

  #failedTemplate(): TemplateResult {
    return html`<p data-cl-part="crop-failed" role="status">${this.#text.cropFailed}</p>`;
  }

  /** The image where it will be, until it can be cropped. */
  #waitingFrame(): TemplateResult {
    return html`<div data-cl-part="crop-frame" data-cl-waiting>
        <img data-cl-part="crop-image" src=${this.options.src} alt="" />
      </div>`;
  }

  protected template(): TemplateResult {
    if (this.#panel) return html`${this.#panel.element}`;
    if (this.#cannotShow) return this.#failedTemplate();
    const tools = createCropTools(this.server ? serverDraw : pageDraw, {
      choices: this.#choices,
      messages: this.#text,
      icons: this.options.icons,
    });
    return html`<div data-cl-part="crop" inert>
      ${this.#waitingFrame()}
      ${tools.element}
    </div>`;
  }

  protected override piece(name: string, key?: unknown): TemplateResult | typeof nothing {
    const controls = this.#controls;
    if (name === "error") return this.#cannotShow ? this.#failedTemplate() : nothing;
    if (this.#cannotShow) return nothing;
    if (name === "frame")
      return controls
        ? asTemplate(
            createCropFrame(templateDraw, controls.contents, {
              "data-cl-disabled": this.options.disabled,
              ...eventAttributes(controls.frameEvents),
            }),
          )
        : this.#waitingFrame();
    const choices = this.#choices;
    const tools = createCropTools(templateDraw, {
      choices,
      messages: this.#text,
      icons: this.options.icons,
      state: controls?.tools ?? { choice: 0, zoom: 1, changed: false, disabled: true },
      actions: controls?.actions,
    });
    switch (name) {
      case "shapes":
        return asTemplate(tools.shapes);
      case "shape": {
        const { id } = key as CropShapeChoice;
        return asTemplate(
          tools.choiceButtons[
            choices.findIndex(({ shape, ratio }) => choiceId(shape, ratio) === id)
          ],
        );
      }
      case "rotate":
        return asTemplate(tools.rotate);
      case "flip":
        return asTemplate(tools.mirror);
      case "zoom-out":
        return asTemplate(tools.zoomOut);
      case "zoom":
        return asTemplate(tools.slider);
      case "zoom-in":
        return asTemplate(tools.zoomIn);
      case "reset":
        return asTemplate(tools.reset);
      default:
        return nothing;
    }
  }

  protected override snapshot(): CropperWidgetState {
    const {
      choice: chosen,
      zoom,
      changed,
    } = this.#controls?.tools ?? {
      choice: 0,
      zoom: 1,
      changed: false,
    };
    return {
      status: this.#cannotShow ? "failed" : this.#controls ? "ready" : "loading",
      crop: this.getCrop(),
      shapes: this.#choices.map(({ shape, ratio, label }, index) => ({
        id: choiceId(shape, ratio),
        label,
        shape,
        aspectRatio: ratio,
        selected: index === chosen,
      })),
      zoom,
      changed,
    };
  }
}

/** Makes an element the controls that choose what part of an image to keep. */
export const createCropper = (
  root: HTMLElement,
  options: CropperOptions,
  layout?: PieceLayout,
): CropperWidget => new Cropper(root, options, layout).mount();

/** The image as the cropper first shows it, for a server to send. */
export const renderCropperPreview = (options: CropperOptions): string =>
  new Cropper(ServerRoot.element(), options).html();

/** The cropper's parts as they're first shown, for a layout of the app's own. */
export const cropperPieces = (options: CropperOptions): PiecesPreview<CropperWidgetState> =>
  new Cropper(ServerRoot.element(), options).pieces();
