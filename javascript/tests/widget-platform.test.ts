import { describe, expect, it } from "bun:test";
import { CALMLENS_STYLES, COMMENTS_STYLES, REVIEWS_STYLES } from "../src/ui";
import { clearClassNames, mergeClassNames, syncClassNames } from "../src/ui/ClassNames";
import { renderWidgetCrashFallback } from "../src/ui/ErrorFallback";
import { whenNearViewport } from "../src/ui/LazyMount";
import {
  assetSheets,
  chatSheets,
  commentSheets,
  composerSheets,
  cropperSheets,
  filmstripSheets,
  mediaSheets,
  pageStripSheets,
  photoEditorSheets,
  pickerSheets,
  reportSheets,
  reviewQueueSheets,
  reviewSheets,
  uploaderSheets,
  viewerSheets,
  waveformSheets,
} from "../src/ui/ReactStyleSheets";
import { WidgetErrorBoundary } from "../src/ui/ReactWidget";
import { CALMLENS_LAYER_ORDER } from "../src/ui/StyleLayer";
import { WIDGET_STYLES } from "../src/ui/WidgetStyles";

const makeFakeElement = (
  tag: string,
  attrs: Record<string, string> = {},
): HTMLElement & {
  _attrs: Map<string, string>;
  _classes: Set<string>;
  _children: any[];
  textContent: string;
} => {
  const _attrs = new Map(Object.entries(attrs));
  const _classes = new Set((attrs.class ?? "").split(/\s+/).filter(Boolean));
  const _children: any[] = [];
  const el: any = {
    tagName: tag.toUpperCase(),
    _attrs,
    _classes,
    _children,
    textContent: "",
    getAttribute: (name: string) => _attrs.get(name) ?? null,
    setAttribute: (name: string, value: string) => {
      _attrs.set(name, value);
    },
    hasAttribute: (name: string) => _attrs.has(name),
    removeAttribute: (name: string) => {
      _attrs.delete(name);
    },
    classList: {
      add: (token: string) => _classes.add(token),
      remove: (token: string) => _classes.delete(token),
      contains: (token: string) => _classes.has(token),
    },
    append: (...nodes: any[]) => _children.push(...nodes),
    replaceChildren: (...nodes: any[]) => {
      _children.length = 0;
      _children.push(...nodes);
    },
    querySelectorAll: (selector: string) => {
      if (selector !== "[data-cl-part], [data-cl-piece]") return [];
      const found: any[] = [];
      const walk = (node: any) => {
        for (const child of node._children ?? []) {
          if (child._attrs?.has("data-cl-part") || child._attrs?.has("data-cl-piece")) {
            found.push(child);
          }
          walk(child);
        }
      };
      walk(el);
      return found;
    },
    ownerDocument: {
      createElement: (childTag: string) => makeFakeElement(childTag),
    },
  };
  return el;
};

describe("widget platform upgrades", () => {
  it("wraps base and component stylesheets in @layer calmlens and reserves :not(:defined)", () => {
    expect(WIDGET_STYLES).toContain(CALMLENS_LAYER_ORDER.trim());
    expect(WIDGET_STYLES).toContain("@layer calmlens.base {");
    expect(WIDGET_STYLES).toContain(":not(:defined):not([hidden])");

    for (const css of [CALMLENS_STYLES, COMMENTS_STYLES, REVIEWS_STYLES]) {
      expect(css).toContain("@layer calmlens.base {");
      expect(css).toContain("@layer calmlens.components {");
    }

    const allSheetGroups = [
      assetSheets,
      chatSheets,
      commentSheets,
      composerSheets,
      cropperSheets,
      filmstripSheets,
      mediaSheets,
      pageStripSheets,
      photoEditorSheets,
      pickerSheets,
      reportSheets,
      reviewQueueSheets,
      reviewSheets,
      uploaderSheets,
      viewerSheets,
      waveformSheets,
    ];
    for (const group of allSheetGroups) {
      for (const sheet of group) {
        expect(sheet.css).toContain(CALMLENS_LAYER_ORDER.trim());
        expect(sheet.css).toMatch(/@layer calmlens\.(?:base|components) \{/);
      }
    }
  });

  it("merges, applies, updates, preserves host classes, and clears WidgetClassNames", () => {
    expect(mergeClassNames(undefined, undefined)).toBeUndefined();
    expect(mergeClassNames({ root: "a", dropzone: "b" }, { root: "c", title: "d" })).toEqual({
      root: "a c",
      dropzone: "b",
      title: "d",
    });

    const root = makeFakeElement("div", { class: "host-root" });
    const dropzone = makeFakeElement("div", { "data-cl-part": "dropzone", class: "host-dz" });
    const piece = makeFakeElement("span", { "data-cl-piece": "upload-name" });
    root.append(dropzone, piece);

    syncClassNames(root, {
      root: "cl-r1 cl-r2",
      dropzone: "p-6 border",
      "upload-name": "font-bold",
    });
    expect([...root._classes].sort()).toEqual(["cl-r1", "cl-r2", "host-root"]);
    expect([...dropzone._classes].sort()).toEqual(["border", "host-dz", "p-6"]);
    expect([...piece._classes]).toEqual(["font-bold"]);

    // Updating removes stale CalmLens classes while leaving host classes untouched.
    syncClassNames(root, { root: "cl-r2", dropzone: "p-4" });
    expect([...root._classes].sort()).toEqual(["cl-r2", "host-root"]);
    expect([...dropzone._classes].sort()).toEqual(["host-dz", "p-4"]);
    expect([...piece._classes]).toEqual([]);

    clearClassNames(root);
    expect([...root._classes]).toEqual(["host-root"]);
    expect([...dropzone._classes]).toEqual(["host-dz"]);
    expect([...piece._classes]).toEqual([]);
  });

  it("isolates render crashes with a Trusted-Types-safe fallback and reports onError", () => {
    const root = makeFakeElement("div");
    const caught: unknown[] = [];
    const boom = new Error("render boom");

    renderWidgetCrashFallback(root, boom, (err) => caught.push(err));
    expect(caught).toEqual([boom]);
    expect(root._children).toHaveLength(1);
    const notice = root._children[0];
    expect(notice.getAttribute("data-cl-notice")).toBe("error");
    expect(notice.getAttribute("role")).toBe("alert");
    expect(notice._children[0].tagName).toBe("P");
    expect(notice._children[0].textContent).toBe("Something went wrong.");
  });

  it("WidgetErrorBoundary catches child errors and calls onError", () => {
    const caught: unknown[] = [];
    const boom = new Error("react boom");
    const boundary = new WidgetErrorBoundary({
      name: "uploader",
      onError: (err) => caught.push(err),
      children: null,
    });
    expect(WidgetErrorBoundary.getDerivedStateFromError()).toEqual({ hasError: true });
    boundary.componentDidCatch(boom);
    expect(caught).toEqual([boom]);
    boundary.state = { hasError: true };
    const fallback = boundary.render() as any;
    expect(fallback.props["data-cl-widget"]).toBe("uploader");
    expect(fallback.props.children.props["data-cl-notice"]).toBe("error");
    expect(fallback.props.children.props.role).toBe("alert");
  });

  it("whenNearViewport calls immediately without IntersectionObserver and defers when present", () => {
    const original = globalThis.IntersectionObserver;
    const root = makeFakeElement("div");
    try {
      // Without IntersectionObserver, runs synchronously (no loading gate).
      // @ts-expect-error testing missing observer
      globalThis.IntersectionObserver = undefined;
      let calls = 0;
      const stop = whenNearViewport(root, () => {
        calls++;
      });
      expect(calls).toBe(1);
      stop();

      // With IntersectionObserver, waits until intersecting, then disconnects.
      let observed: any;
      let disconnected = false;
      let trigger: ((entries: Array<{ isIntersecting: boolean }>) => void) | undefined;
      globalThis.IntersectionObserver = class {
        constructor(callback: (entries: Array<{ isIntersecting: boolean }>) => void) {
          trigger = callback;
        }
        observe(el: any) {
          observed = el;
        }
        disconnect() {
          disconnected = true;
        }
      } as any;

      let lazyCalls = 0;
      whenNearViewport(root, () => {
        lazyCalls++;
      });
      expect(observed).toBe(root);
      expect(lazyCalls).toBe(0);
      trigger!([{ isIntersecting: false }]);
      expect(lazyCalls).toBe(0);
      trigger!([{ isIntersecting: true }]);
      expect(lazyCalls).toBe(1);
      expect(disconnected).toBe(true);
      // Fires only once.
      trigger!([{ isIntersecting: true }]);
      expect(lazyCalls).toBe(1);
    } finally {
      globalThis.IntersectionObserver = original;
    }
  });
});
