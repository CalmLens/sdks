import { afterEach, describe, expect, it } from "bun:test";
import { applySiteTheme, type SiteTheme } from "../src/ui";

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
  });

  it("follows the visitor's setting when it leaves the background to the scheme", () => {
    const change = prefers("dark");
    const element = document.createElement("div");
    applySiteTheme(element, theme({}));
    expect(element.dataset.colorScheme).toBe("dark");
    change("light");
    expect(element.dataset.colorScheme).toBe("light");
  });

  it("keeps a light background of its own light under a dark setting", () => {
    const change = prefers("dark");
    const element = document.createElement("div");
    applySiteTheme(element, theme({ background: "#fdf6e3" }));
    expect(element.dataset.colorScheme).toBe("light");
    change("light");
    expect(element.dataset.colorScheme).toBe("light");
  });

  it("keeps a dark background of its own dark under a light setting", () => {
    prefers("light");
    const element = document.createElement("div");
    applySiteTheme(element, theme({ background: "#102030" }));
    expect(element.dataset.colorScheme).toBe("dark");
  });
});
