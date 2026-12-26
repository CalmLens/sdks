import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import { waitFor, within } from "@testing-library/dom";
import { cropTransform, type ImageCrop, renderCropperPreview } from "../src/ui/cropper";
import { fromImageCrop, toImageCrop } from "../src/ui/cropper/CropArea";
import { type MountedBinding, WIDGET_BINDINGS } from "./widget-mount";

const messages = {
  cropArea: "msg:area",
  cropRotate: "msg:rotate",
  cropFlip: "msg:flip",
  cropReset: "msg:reset",
  cropSquare: "msg:square",
  cropFailed: "msg:failed",
};
const SRC = "https://cdn.example.com/photo.jpg";

let mounted: MountedBinding | undefined;
let restore: (() => void) | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  restore?.();
  document.body.replaceChildren();
});

/** Images load at a size, which the test's browser can't do. */
const loadImages = (width: number, height: number) => {
  const image = HTMLImageElement.prototype;
  const decode = spyOn(image, "decode").mockResolvedValue(undefined);
  const sizes = { naturalWidth: width, naturalHeight: height };
  const own = Object.keys(sizes).map(
    (name) => [name, Object.getOwnPropertyDescriptor(image, name)!] as const,
  );
  for (const [name, value] of Object.entries(sizes))
    Object.defineProperty(image, name, { configurable: true, get: () => value });
  restore = () => {
    decode.mockRestore();
    for (const [name, descriptor] of own) Object.defineProperty(image, name, descriptor);
  };
};

const press = (element: HTMLElement, key: string, shiftKey = false) =>
  element.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, bubbles: true }));

describe("cropTransform", () => {
  it.each<[ImageCrop, unknown]>([
    [
      { x: 10, y: 20, width: 300, height: 200 },
      { trim: { left: 10, top: 20, width: 300, height: 200 } },
    ],
    [
      { x: 0, y: 0, width: 90, height: 90, rotate: 270, flip: "h", shape: "circle" },
      {
        trim: { left: 0, top: 0, width: 90, height: 90 },
        rotate: 270,
        flip: "h",
        radius: "max",
      },
    ],
  ])("makes a CDN transform of %j", (crop, transform) => {
    expect(cropTransform(crop)).toEqual(transform as never);
  });
});

describe("a crop of a turned image", () => {
  const image = { width: 400, height: 300 };
  it.each([0, 90, 180, 270] as const)("comes back the same at %i degrees", (rotate) => {
    for (const flip of [undefined, "h"] as const) {
      const crop: ImageCrop = {
        x: 10,
        y: 20,
        width: 100,
        height: 60,
        rotate,
        ...(flip && { flip }),
        shape: "rectangle",
      };
      const { area, turn } = fromImageCrop(crop, image);
      expect(toImageCrop(area, image, turn, "rectangle")).toEqual(crop);
    }
  });
});

describe.each(WIDGET_BINDINGS)("CalmLensCropper ($name)", ({ mount }) => {
  const view = () => within(mounted!.container);
  const area = () => view().findByRole("group", { name: messages.cropArea });

  it("gives the crop in the image's own pixels as it's moved, resized, turned and reset", async () => {
    loadImages(400, 300);
    const onChange = mock();
    mounted = await mount("CalmLensCropper", { src: SRC, messages, onChange });
    const selection = await area();
    expect(onChange).not.toHaveBeenCalled();

    press(selection, "ArrowLeft", true);
    const crop = onChange.mock.lastCall![0] as ImageCrop;
    expect(crop).toMatchObject({ x: 0, y: 0, rotate: 0 });
    expect(crop.width).toBeLessThan(400);

    view().getByRole("button", { name: messages.cropRotate }).click();
    expect(onChange).toHaveBeenLastCalledWith({ ...crop, rotate: 90 });
    view().getByRole("button", { name: messages.cropFlip }).click();
    expect(onChange).toHaveBeenLastCalledWith({ ...crop, rotate: 270, flip: "h" });

    view().getByRole("button", { name: messages.cropReset }).click();
    expect(onChange).toHaveBeenLastCalledWith({
      x: 0,
      y: 0,
      width: 400,
      height: 300,
      rotate: 0,
      shape: "rectangle",
    });
  });

  it("shows the crop it's given, for the full size of a smaller copy", async () => {
    loadImages(400, 300);
    const onChange = mock();
    const options = { src: SRC, messages, imageSize: { width: 4000, height: 3000 }, onChange };
    mounted = await mount("CalmLensCropper", {
      ...options,
      value: { x: 1000, y: 500, width: 800, height: 600 },
    });
    press(await area(), "ArrowRight");
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ x: 1080, y: 500, width: 800, height: 600 }),
    );
    await mounted.update({ ...options, value: { x: 0, y: 0, width: 900, height: 900 } });
    press(await area(), "ArrowDown");
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ x: 0, y: 80, width: 900, height: 900 }),
    );
  });

  it("has the buttons the server sent, in the same order", async () => {
    loadImages(400, 300);
    const options = { src: SRC, messages };
    const served = document.createElement("div");
    served.innerHTML = renderCropperPreview(options);
    mounted = await mount("CalmLensCropper", options);
    await area();
    const names = (root: HTMLElement) =>
      [...root.querySelectorAll("button, input")].map(
        (control) => control.getAttribute("aria-label") ?? control.textContent,
      );
    expect(names(served)).toEqual(names(mounted.container));
  });

  it("can't be changed while disabled", async () => {
    loadImages(400, 300);
    const onChange = mock();
    mounted = await mount("CalmLensCropper", { src: SRC, messages, disabled: true, onChange });
    await area();
    const rotate = view().getByRole<HTMLButtonElement>("button", { name: messages.cropRotate });
    expect(rotate.disabled).toBe(true);
    rotate.click();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("says when the image can't be shown", async () => {
    const spy = spyOn(HTMLImageElement.prototype, "decode").mockRejectedValue(new Error("no"));
    restore = () => spy.mockRestore();
    mounted = await mount("CalmLensCropper", { src: SRC, messages });
    await waitFor(() => expect(view().getByText(messages.cropFailed)).toBeTruthy());
  });
});
