import { expect, test } from "bun:test";
import { entityParts } from "../src/content.js";
import type { Entity } from "../src/contentfulApi.js";

const entry = (fields: Entity["fields"]): Entity => ({
  sys: { id: "e1", type: "Entry", version: 1 },
  fields,
});

test("Rich Text is read one line per block, without links, dates or embedded entries", () => {
  const [text] = entityParts(
    entry({
      body: {
        "en-US": {
          nodeType: "document",
          content: [
            {
              nodeType: "paragraph",
              content: [
                { nodeType: "text", value: "Hello " },
                {
                  nodeType: "hyperlink",
                  data: { uri: "https://example.com" },
                  content: [{ nodeType: "text", value: "world" }],
                },
              ],
            },
            {
              nodeType: "embedded-entry-block",
              data: { target: { sys: { type: "Link", linkType: "Entry", id: "x" } } },
              content: [],
            },
            { nodeType: "heading-2", content: [{ nodeType: "text", value: "Next" }] },
          ],
        },
      },
      author: { "en-US": { sys: { type: "Link", linkType: "Entry", id: "author-1" } } },
      date: { "en-US": "2026-12-01T10:00:00Z" },
      tags: { "en-US": ["one", "two"] },
    }),
    { files: true },
  );
  expect(text?.value.split("\n")).toEqual(["Hello world", "Next", "one", "two"]);
});

test("an asset's images and video are files; other files are not", () => {
  const file = (url: string, contentType: string) => ({ url, contentType });
  const parts = entityParts(
    {
      sys: { id: "a1", type: "Asset", version: 1 },
      fields: {
        title: { "en-US": "Title" },
        file: {
          "en-US": file("//images.ctfassets.net/s/a/photo.jpg", "image/jpeg"),
          "de-DE": file("//videos.ctfassets.net/s/a/clip.mp4", "video/mp4"),
          "fr-FR": file("//assets.ctfassets.net/s/a/doc.pdf", "application/pdf"),
        },
      },
    },
    { files: true },
  );
  expect(parts.map((part) => part.value)).toEqual([
    "Title",
    "https://images.ctfassets.net/s/a/photo.jpg",
    "https://videos.ctfassets.net/s/a/clip.mp4",
  ]);
});

test("the fields option limits what's read", () => {
  const parts = entityParts(
    entry({ title: { "en-US": "Only this" }, body: { "en-US": "Not this" } }),
    {
      files: true,
      fields: ["title"],
    },
  );
  expect(parts.map((part) => part.value)).toEqual(["Only this"]);
});
