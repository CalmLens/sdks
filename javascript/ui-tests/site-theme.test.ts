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
  primary: null,
  background: null,
  surface: null,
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
    expect(element.dataset.colorScheme).toBe("dark");
    change("light");
    expect(element.dataset.colorScheme).toBe("light");
  });

  it("stays light on a light page when the visitor's setting is dark", () => {
    prefers("dark");
    const element = placed();
    applySiteTheme(element, theme({}));
    expect(element.dataset.colorScheme).toBe("light");
  });

  it("follows a page that switches its own background between light and dark", async () => {
    prefers("light");
    document.body.style.backgroundColor = "#111111";
    const element = placed();
    applySiteTheme(element, theme({}));
    expect(element.dataset.colorScheme).toBe("dark");
    document.body.style.backgroundColor = "#fafafa";
    await waitFor(() => expect(element.dataset.colorScheme).toBe("light"));
  });

  it("takes the scheme of a dark card it sits on in a light page", () => {
    prefers("light");
    const card = placed();
    card.style.backgroundColor = "#1b1d22";
    const element = placed(card);
    applySiteTheme(element, theme({}));
    expect(element.dataset.colorScheme).toBe("dark");
  });

  it("draws its own light background in light mode only, and dark mode's own in dark mode", () => {
    document.documentElement.style.colorScheme = "light dark";
    const change = prefers("light");
    const element = placed();
    applySiteTheme(element, theme({ background: "#fdf6e3" }));
    expect(element.style.getPropertyValue("--calmlens-site-background")).toBe("#fdf6e3");
    change("dark");
    expect(element.dataset.colorScheme).toBe("dark");
    expect(element.style.getPropertyValue("--calmlens-site-background")).toBe(
      SCHEME_COLORS.dark.background,
    );
  });
});
