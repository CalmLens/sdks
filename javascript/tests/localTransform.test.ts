import { describe, expect, test } from "bun:test";
import { layOutTransform, localTransformOf } from "../src/ui/LocalTransform";

const PHOTO = { width: 1920, height: 1280 };

describe("localTransformOf", () => {
  test("knows what a browser can apply, however it is written", () => {
    const expected = { width: 640, height: 640, fit: "cover", gravity: "top" };
    expect(localTransformOf(undefined, expected as never)).toEqual(expected);
    expect(localTransformOf(undefined, "fit=cover,gravity=top,height=640,width=640")).toEqual(
      expected,
    );
    expect(localTransformOf("sm", undefined)).toEqual({ width: 640, fit: "scale-down" });
    expect(localTransformOf(undefined, "aspectRatio=16%3A9")).toEqual({ aspectRatio: "16:9" });
  });

  test("leaves out what changes nothing that is seen", () => {
    expect(localTransformOf(undefined, undefined)).toEqual({});
    expect(localTransformOf(undefined, { format: "auto", quality: 70 })).toEqual({});
    expect(localTransformOf(undefined, { rotate: 0, fit: "cover" })).toEqual({});
  });

  test.each([
    ["a face crop", undefined, { width: 200, height: 200, fit: "cover", gravity: "face" }],
    ["a padded image", undefined, { width: 200, height: 200, fit: "pad" }],
    ["an effect", undefined, { width: 200, blur: 5 }],
    ["nested options", undefined, "border.color=ff0000,border.width=2"],
    ["something newer than this", undefined, { sparkle: true }],
    ["a face lens", "avatar", undefined],
    ["a lens of the project's own", "card", undefined],
  ])("leaves %s to CalmLens", (_, lens, transform) => {
    expect(localTransformOf(lens, transform as never)).toBeUndefined();
  });
});

// The sizes CalmLens gives a 1920 by 1280 image
describe("layOutTransform", () => {
  test.each([
    [{ width: 640 }, [640, 427, 0, 0]],
    [{ width: 5000 }, [1920, 1280, 0, 0]],
    [{ width: 640, height: 640 }, [640, 427, 0, 0]],
    [{ width: 320, dpr: 2 }, [640, 427, 0, 0]],
    [{ width: 640, height: 640, fit: "cover" }, [640, 640, 160, 0]],
    [{ width: 640, height: 640, fit: "cover", gravity: "left" }, [640, 640, 0, 0]],
    [{ width: 640, height: 640, fit: "cover", gravity: "right" }, [640, 640, 320, 0]],
    [{ width: 1024, height: 640, fit: "cover" }, [1024, 640, 0, 22]],
    [{ width: 640, height: 640, fit: "squeeze" }, [640, 640, 0, 0]],
    [{ width: 3840, height: 3840, fit: "contain" }, [3840, 2560, 0, 0]],
    [{ width: 3000, height: 1000, fit: "crop" }, [1920, 1000, 0, 140]],
    [{ width: 3000, height: 3000, fit: "aspect-crop" }, [1280, 1280, 320, 0]],
    [{ aspectRatio: "1:1" }, [1280, 1280, 320, 0]],
    [{ aspectRatio: "16:9", width: 640 }, [640, 360, 0, 34]],
    [
      { width: 640, height: 640, fit: "cover", gravity: { mode: "box-center", x: 1, y: 0.5 } },
      [640, 640, 320, 0],
    ],
    [
      { width: 640, height: 640, fit: "cover", gravity: { mode: "remainder", x: 0.25, y: 0 } },
      [640, 640, 80, 0],
    ],
  ])("%j", (options, [width, height, x, y]) => {
    const { kept } = layOutTransform(PHOTO, options as never);
    expect(kept).toEqual({ width: width!, height: height!, x: x!, y: y! });
  });
});
