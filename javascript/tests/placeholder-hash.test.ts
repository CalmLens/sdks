import { expect, it } from "bun:test";
import { encodePlaceholderHash } from "../src/ui/BrowserPlaceholder";

/** A gradient, see-through down its left third with `alpha`. */
const pixels = (width: number, height: number, alpha: boolean) =>
  new Uint8ClampedArray(
    Array.from({ length: width * height }, (_, i) => {
      const x = i % width;
      const y = Math.floor(i / width);
      return [
        (x * 255) / width,
        (y * 255) / height,
        ((x + y) * 3) % 256,
        alpha && x < width / 3 ? 0 : 255,
      ];
    }).flat(),
  );

// What CalmLens stores for the same pixels, so its placeholder looks the same as the browser's.
it.each([
  [100, 60, false, "HwgKRJpidodwlYh3mHeQkwf4hw=="],
  [37, 80, false, "3/cNMxpxUFeJeHd3gNQP+Hc="],
  [64, 64, true, "JFiGPRBK1HeAnIRbesXQSvyEQJiIiIiIdw=="],
] as const)(
  "makes the ThumbHash CalmLens does of a %d by %d image (alpha: %p)",
  (width, height, alpha, hash) => {
    expect(encodePlaceholderHash(width, height, pixels(width, height, alpha))).toBe(hash);
  },
);
