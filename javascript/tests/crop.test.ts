import { expect, test } from "bun:test";
import {
  type CropArea,
  canCrop,
  largestCropArea,
  moveCropArea,
  resizeCropArea,
} from "../src/ui/BrowserCrop";

const image = { width: 400, height: 200 };

const expectInside = (area: CropArea) => {
  expect(area.x).toBeGreaterThanOrEqual(0);
  expect(area.y).toBeGreaterThanOrEqual(0);
  expect(area.x + area.width).toBeLessThanOrEqual(image.width + 1e-6);
  expect(area.y + area.height).toBeLessThanOrEqual(image.height + 1e-6);
};

test("starts with the whole image, or the largest centred area of a ratio", () => {
  expect(largestCropArea(image)).toEqual({ x: 0, y: 0, ...image });
  expect(largestCropArea(image, 1)).toEqual({ x: 100, y: 0, width: 200, height: 200 });
  expect(largestCropArea(image, 4)).toEqual({ x: 0, y: 50, width: 400, height: 100 });
});

test("moving stops at the image's edges and keeps the size", () => {
  const area = { x: 100, y: 50, width: 100, height: 100 };
  expect(moveCropArea(area, image, -500, 20)).toEqual({ ...area, x: 0, y: 70 });
  expect(moveCropArea(area, image, 500, 500)).toEqual({ ...area, x: 300, y: 100 });
});

test("a corner keeps the opposite one still, the ratio, and the area inside the image", () => {
  const area = { x: 100, y: 50, width: 100, height: 100 };
  expect(resizeCropArea(area, image, "se", { x: 260, y: 90 })).toEqual({
    x: 100,
    y: 50,
    width: 160,
    height: 40,
  });
  for (const corner of ["nw", "ne", "sw", "se"] as const)
    for (const point of [
      { x: -900, y: -900 },
      { x: 900, y: 900 },
      { x: 150, y: 100 },
      { x: -900, y: 900 },
    ])
      for (const ratio of [undefined, 1, 1.5]) {
        const start = ratio ? { ...area, height: area.width / ratio } : area;
        const next = resizeCropArea(start, image, corner, point, ratio);
        expectInside(next);
        expect(Math.min(next.width, next.height)).toBeGreaterThan(5);
        if (ratio) expect(next.width / next.height).toBeCloseTo(ratio);
        const west = corner.endsWith("w");
        const north = corner.startsWith("n");
        expect(west ? next.x + next.width : next.x).toBeCloseTo(
          west ? start.x + start.width : start.x,
        );
        expect(north ? next.y + next.height : next.y).toBeCloseTo(
          north ? start.y + start.height : start.y,
        );
      }
});

test("leaves out files that cropping would break", () => {
  expect(["image/jpeg", "image/png", "image/webp"].every((type) => canCrop({ type }))).toBe(true);
  expect(
    ["image/gif", "image/svg+xml", "video/mp4", "application/pdf", ""].some((type) =>
      canCrop({ type }),
    ),
  ).toBe(false);
});
