// The names the viewers had before still work.
import { expect, it } from "bun:test";
import * as elements from "../src/elements";
import * as react from "../src/react";
import * as svelte from "../src/svelte/index.js";
import * as vue from "../src/vue";

it.each(["Text", "Document", "Spreadsheet"] as const)("keeps CalmLens%sViewer", (kind) => {
  for (const binding of [react, vue, svelte]) {
    expect(binding[`CalmLens${kind}Viewer`] as unknown).toBe(binding[`CalmLens${kind}`]);
  }
  const tag = `calmlens-${kind.toLowerCase()}`;
  const viewer = elements[`CalmLens${kind}Element`];
  expect(document.createElement(tag)).toBeInstanceOf(viewer);
  expect(document.createElement(`${tag}-viewer`)).toBeInstanceOf(viewer);
});
