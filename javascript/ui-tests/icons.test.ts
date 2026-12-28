// Every widget draws the app's own icons, whatever they are.
import { describe, expect, it, onTestFinished } from "bun:test";
import { type AttachableWidget, attach } from "../src/ui";
import { renderFileIconSvg } from "../src/ui/FileIcons";
import { createIcon, ICONS, iconAttributes, iconPath } from "../src/ui/Icons";
import { CASES } from "./visual/cases";

describe("your own icons", () => {
  it.each([
    "commentsWidget",
    "reviewsWidget",
    "mediaPickerWidget",
    "reviewQueueWidget",
    "pageStripWidget",
    "textWidget",
    "spreadsheetWidget",
  ])("shows your spinner while a %s loads", (name) => {
    const { widget, options } = CASES[name]!.loading!;
    const root = document.body.appendChild(document.createElement("div"));
    const mounted = attach(
      root,
      widget as AttachableWidget<never>,
      {
        ...options,
        icons: { spinner: "M7 7" },
      } as never,
    );
    onTestFinished(() => {
      mounted.destroy();
      root.remove();
    });
    expect(mounted.element.querySelector('[data-cl-part="spinner"] path')?.getAttribute("d")).toBe(
      "M7 7",
    );
  });

  it("takes a path, or a solid icon on a canvas of its own", () => {
    expect(iconPath("play", { play: "M1 1" })).toBe("M1 1");
    const icons = { play: { path: "M0 0h9v9z", viewBox: "0 0 9 9", filled: true } };
    const svg = createIcon("play", icons);
    expect(svg.getAttribute("viewBox")).toBe("0 0 9 9");
    expect(svg.getAttribute("fill")).toBe("currentColor");
    expect(svg.getAttribute("stroke")).toBe("none");
    expect(svg.querySelector("path")?.getAttribute("d")).toBe("M0 0h9v9z");
  });

  it("keeps the built-in icon for a name without one", () => {
    expect(iconPath("pause", { play: "M1 1" })).toBe(ICONS.pause);
    expect(iconAttributes("pause", { pause: "" }).fill).toBe("none");
  });

  it("prefers a file type's icon to the one for every file", () => {
    const pdf = { family: "documents" as const, extension: "pdf" };
    const icons = { file: "M1 1", "file:documents": { path: "M2 2", filled: true } };
    expect(renderFileIconSvg(pdf, 24, icons)).toContain('d="M2 2"');
    expect(renderFileIconSvg({ family: "audio", extension: "mp3" }, 24, icons)).toContain(
      'd="M1 1"',
    );
  });
});
