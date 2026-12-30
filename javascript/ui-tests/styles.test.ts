import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { createElement, Fragment } from "react";
import { renderToString } from "react-dom/server";
import "../src/elements";
import * as react from "../src/react";
import { applySiteTheme } from "../src/ui";
import { COMMENTS_STYLES } from "../src/ui/comments/Styles";
import { COMPOSER_STYLES } from "../src/ui/composer/Styles";
import { BINDINGS, type Mounted } from "./bindings";

const SRC = "https://cdn.calmlens.com/v1/assets/proj_8fK2mQx7Lp4NvB3tRz9Y/asset_1";
const asset = { src: SRC, alt: "A cat" };
const STYLESHEET_RULE = '[data-cl-widget="asset"] {';

/** A stylesheet with its cascade layers as media blocks: happy-dom reads those, but not layers. */
const readable = (css: string) =>
  css.replace(/@layer [^{;]+;/g, "").replace(/@layer [^{;]+\{/g, "@media all {");

let mounted: Mounted | undefined;
let request: { mockRestore(): void };
// The assets' details are never answered, so no request reaches the network or reports an error in
// another test
beforeEach(() => {
  request = spyOn(globalThis, "fetch").mockImplementation((() => new Promise(() => {})) as never);
});
afterEach(() => {
  request.mockRestore();
  mounted?.unmount();
  mounted = undefined;
  for (const style of document.querySelectorAll("style")) style.remove();
});

const pageStyles = () =>
  [...document.querySelectorAll("style")].filter((style) =>
    style.textContent?.includes(STYLESHEET_RULE),
  );

describe("the components' stylesheet", () => {
  it("is in React's server HTML once, ahead of the asset, however many components render", () => {
    const html = renderToString(
      createElement(
        Fragment,
        null,
        createElement(react.CalmLensAsset, asset),
        createElement(react.CalmLensAsset, { ...asset, src: `${SRC}2` }),
      ),
    );
    expect(html.split(STYLESHEET_RULE)).toHaveLength(2);
    expect(html.indexOf(STYLESHEET_RULE)).toBeLessThan(html.indexOf("<figure"));
  });

  it("is left out of React's output when unstyled", () => {
    const html = renderToString(createElement(react.CalmLensAsset, { ...asset, unstyled: true }));
    expect(html).not.toContain(STYLESHEET_RULE);
  });

  for (const binding of BINDINGS.filter((candidate) => candidate.name !== "React"))
    it(`is never added to the page by the ${binding.name} binding`, async () => {
      mounted = binding.mountAsset({ ...asset, info: undefined });
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(pageStyles()).toHaveLength(0);
    });

  it("lets a composer inside comments inherit custom properties unless it has a theme of its own, while standalone composer keeps defaults", () => {
    const style = document.head.appendChild(document.createElement("style"));
    style.textContent = readable(`${COMMENTS_STYLES}\n${COMPOSER_STYLES}`);

    const standalone = document.body.appendChild(document.createElement("calmlens-composer"));
    const comments = document.body.appendChild(document.createElement("div"));
    comments.setAttribute("data-cl-widget", "comments");
    const inlineComposer = comments.appendChild(document.createElement("form"));
    inlineComposer.setAttribute("data-cl-part", "composer");
    const nestedComposer = comments.appendChild(document.createElement("calmlens-composer"));
    const themedComposer = comments.appendChild(document.createElement("calmlens-composer"));
    applySiteTheme(themedComposer, {
      colorScheme: "light",
      light: { primary: "#0b3428", surface: null },
      dark: { primary: null, surface: null },
      radius: null,
      fontFamily: null,
    });

    try {
      expect(standalone.getAttribute("data-cl-widget")).toBe("composer");
      expect(nestedComposer.getAttribute("data-cl-widget")).toBe("composer");
      expect(inlineComposer.hasAttribute("data-cl-widget")).toBe(false);

      // The rule declaring --calmlens-primary / --calmlens-surface / --calmlens-radius is for
      // top-level widgets and those with a theme, so neither [data-cl-part="composer"] nor a
      // nested [data-cl-widget="composer"] without one resets them.
      const rules = [...(style.sheet?.cssRules ?? [])].flatMap((rule) => [
        ...(rule as CSSMediaRule).cssRules,
      ]);
      const themeRules = rules.filter((rule) => rule.cssText.includes("--calmlens-primary:"));
      expect(themeRules).toHaveLength(2);
      for (const rule of themeRules) {
        // happy-dom can't match the first selector, so only the second is tried on the elements
        const themed = "[data-cl-widget][data-cl-scheme]";
        expect((rule as CSSStyleRule).selectorText).toBe(
          `:where([data-cl-widget]:not([data-cl-widget] [data-cl-widget]), ${themed})`,
        );
        expect(themedComposer.matches(themed)).toBe(true);
        expect(nestedComposer.matches(themed)).toBe(false);
      }
    } finally {
      standalone.remove();
      comments.remove();
    }
  });
});
