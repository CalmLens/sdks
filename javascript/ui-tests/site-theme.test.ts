import { afterEach, describe, expect, it } from "bun:test";
import { waitFor } from "@testing-library/dom";
import { applySiteTheme, SCHEME_COLORS, type SiteTheme } from "../src/ui";

/** Sets the visitor's light or dark setting, returning a way to change it later. */
const prefers = (scheme: "light" | "dark") => {
  let dark = scheme === "dark";
  const listeners = new Set<() => void>();
  globalThis.matchMedia = ((query: string) => ({
    get matches() {
      return query === "(prefers-color-scheme: dark)" && dark;
    },
    media: query,
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
  })) as unknown as typeof matchMedia;
  return (next: "light" | "dark") => {
    dark = next === "dark";
    for (const listener of listeners) listener();
  };
};

const theme = (overrides: Partial<SiteTheme>): SiteTheme => ({
  colorScheme: "auto",
  light: { primary: null, surface: null },
  dark: { primary: null, surface: null },
  radius: null,
  fontFamily: null,
  ...overrides,
});

describe("an auto site theme", () => {
  const original = globalThis.matchMedia;
  afterEach(() => {
    globalThis.matchMedia = original;
    document.documentElement.style.colorScheme = "";
    document.body.style.backgroundColor = "";
    document.body.replaceChildren();
  });

  /** A widget's element on the page, as the components theme it. */
  const placed = (parent: HTMLElement = document.body) => {
    const element = document.createElement("div");
    parent.append(element);
    return element;
  };

  it("follows the visitor's setting on a page that allows both schemes", () => {
    document.documentElement.style.colorScheme = "light dark";
    const change = prefers("dark");
    const element = placed();
    applySiteTheme(element, theme({}));
    expect(element.dataset.clScheme).toBe("dark");
    change("light");
    expect(element.dataset.clScheme).toBe("light");
  });

  it("stays light on a light page when the visitor's setting is dark", () => {
    prefers("dark");
    const element = placed();
    applySiteTheme(element, theme({}));
    expect(element.dataset.clScheme).toBe("light");
  });

  it("follows a page that switches its own background between light and dark", async () => {
    prefers("light");
    document.body.style.backgroundColor = "#111111";
    const element = placed();
    applySiteTheme(element, theme({}));
    expect(element.dataset.clScheme).toBe("dark");
    document.body.style.backgroundColor = "#fafafa";
    await waitFor(() => expect(element.dataset.clScheme).toBe("light"));
  });

  it("takes the scheme of a dark card it sits on in a light page", () => {
    prefers("light");
    const card = placed();
    card.style.backgroundColor = "#1b1d22";
    const element = placed(card);
    applySiteTheme(element, theme({}));
    expect(element.dataset.clScheme).toBe("dark");
  });

  it("draws the light palette in light mode and the dark palette in dark mode", () => {
    document.documentElement.style.colorScheme = "light dark";
    const change = prefers("light");
    const element = placed();
    applySiteTheme(
      element,
      theme({
        light: { primary: "#0369a1", surface: "#f1f5f9" },
        dark: { primary: "#38bdf8", surface: "#12263d" },
      }),
    );
    expect(element.style.getPropertyValue("--calmlens-theme-surface")).toBe("#f1f5f9");
    expect(element.style.getPropertyValue("--calmlens-theme-background")).toBe(
      SCHEME_COLORS.light.background,
    );
    change("dark");
    expect(element.dataset.clScheme).toBe("dark");
    expect(element.style.getPropertyValue("--calmlens-theme-surface")).toBe("#12263d");
    expect(element.style.getPropertyValue("--calmlens-theme-primary")).toBe("#38bdf8");
  });

  it("updates after background-color transitions finish or cancel, and cleans up on unsubscribe", async () => {
    prefers("light");
    document.body.style.backgroundColor = "#fafafa";
    const element = placed();
    applySiteTheme(element, theme({}));
    expect(element.dataset.clScheme).toBe("light");

    // Unrelated transitions don't trigger a re-evaluation, while background-color / all do.
    document.body.style.backgroundColor = "#111111";
    const opacityEnd = new Event("transitionend", { bubbles: true });
    Object.defineProperty(opacityEnd, "propertyName", { value: "opacity" });
    document.body.dispatchEvent(opacityEnd);
    await new Promise((resolve) => setTimeout(resolve, 25));
    // Wait: MutationObserver on style attribute may have fired in microtask; test via CSS class/computed style override:
    const originalGetComputedStyle = globalThis.getComputedStyle;
    let bodyBackground = "#fafafa";
    globalThis.getComputedStyle = ((node: Element) => {
      const base = originalGetComputedStyle(node);
      if (node === document.body) {
        return new Proxy(base, {
          get(target, prop) {
            if (prop === "backgroundColor") return bodyBackground;
            const value = Reflect.get(target, prop);
            return typeof value === "function" ? value.bind(target) : value;
          },
        });
      }
      return base;
    }) as typeof getComputedStyle;

    try {
      const elem = placed();
      applySiteTheme(elem, theme({}));
      expect(elem.dataset.clScheme).toBe("light");

      // At t=0 when class toggles, computed backgroundColor is still pre-transition light.
      document.documentElement.classList.add("dark");
      await Promise.resolve();
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(elem.dataset.clScheme).toBe("light");

      // Opacity transition doesn't update scheme; background-color transitionend catches up.
      bodyBackground = "#111111";
      const ignored = new Event("transitionend", { bubbles: true });
      Object.defineProperty(ignored, "propertyName", { value: "opacity" });
      document.body.dispatchEvent(ignored);
      await Promise.resolve();
      expect(elem.dataset.clScheme).toBe("light");

      const bgEnd = new Event("transitionend", { bubbles: true });
      Object.defineProperty(bgEnd, "propertyName", { value: "background-color" });
      document.body.dispatchEvent(bgEnd);
      await waitFor(() => expect(elem.dataset.clScheme).toBe("dark"));

      // transitioncancel with propertyName "all" also catches up.
      bodyBackground = "#fafafa";
      const allCancel = new Event("transitioncancel", { bubbles: true });
      Object.defineProperty(allCancel, "propertyName", { value: "all" });
      document.documentElement.dispatchEvent(allCancel);
      await waitFor(() => expect(elem.dataset.clScheme).toBe("light"));

      // Unsubscribing cleans up transition listeners.
      applySiteTheme(elem, undefined);
      applySiteTheme(element, undefined);
      bodyBackground = "#111111";
      const afterUnsub = new Event("transitionend", { bubbles: true });
      Object.defineProperty(afterUnsub, "propertyName", { value: "background-color" });
      document.body.dispatchEvent(afterUnsub);
      await new Promise((resolve) => setTimeout(resolve, 25));
      expect(elem.dataset.clScheme).toBeUndefined();
    } finally {
      globalThis.getComputedStyle = originalGetComputedStyle;
      document.documentElement.classList.remove("dark");
    }
  });
});
