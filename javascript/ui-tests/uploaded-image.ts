import { onTestFinished, spyOn } from "bun:test";
import { createUploadController } from "../src/ui";

/** Uploads an image the browser reads as this many pixels; its asset's URL. */
export const uploadImage = async (width: number, height: number) => {
  const original = globalThis.createImageBitmap;
  globalThis.createImageBitmap = (async () => ({
    width,
    height,
    close: () => {},
  })) as unknown as typeof createImageBitmap;
  const canvas = spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () =>
      ({
        drawImage: () => {},
        scale: () => {},
        translate: () => {},
        rotate: () => {},
        getImageData: (_x: number, _y: number, w: number, h: number) => ({
          data: new Uint8ClampedArray(w * h * 4).fill(255),
        }),
      }) as never,
  );
  onTestFinished(() => {
    globalThis.createImageBitmap = original;
    canvas.mockRestore();
  });
  const assetId = `ast_${crypto.randomUUID()}`;
  const upload = () =>
    createUploadController({ upload: async () => ({ assetId }) }).addFiles([
      new File(["pixels"], "cat.png", { type: "image/png" }),
    ]);
  return { url: `https://cdn.calmlens.com/v1/assets/proj_1/${assetId}`, upload };
};
