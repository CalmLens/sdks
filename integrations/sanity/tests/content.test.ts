import { expect, test } from "bun:test";
import { documentParts } from "../src/content.js";
import { post } from "./FakeSanity.js";

const options = { images: true };

test("Portable Text is read as its spans' text, without styles, marks, keys or slugs", () => {
  const document = post("p1", "Title", "", {
    body: [
      {
        _type: "block",
        _key: "k",
        style: "h2",
        listItem: "bullet",
        markDefs: [{ _type: "link", _key: "m", href: "https://example.com" }],
        children: [
          { _type: "span", _key: "a", text: "Hello ", marks: ["strong"] },
          { _type: "span", _key: "b", text: "world", marks: ["m"] },
        ],
      },
    ],
    author: { _type: "reference", _ref: "author-1" },
    publishedAt: "2026-12-01T10:00:00Z",
    seo: { description: "Nested text" },
  });
  const [text] = documentParts(document, options);
  expect(text?.value.split("\n")).toEqual(["Title", "Hello world", "Nested text"]);
});

test("images are found anywhere in the document, once each, with their alternative text read", () => {
  const image = (ref: string) => ({
    _type: "image",
    asset: { _type: "reference", _ref: ref },
    alt: "Alt",
  });
  const document = post("p1", "T", "B", {
    cover: image("image-a-1x1-png"),
    gallery: [image("image-b-1x1-jpg"), image("image-a-1x1-png")],
    attachment: { _type: "file", asset: { _type: "reference", _ref: "file-c-pdf" } },
  });
  const parts = documentParts(document, options);
  expect(parts.filter((p) => p.kind === "image").map((p) => p.value)).toEqual([
    "image-a-1x1-png",
    "image-b-1x1-jpg",
  ]);
  expect(parts[0]?.value).toContain("Alt");
  expect(documentParts(document, { images: false }).map((p) => p.kind)).toEqual(["text"]);
});

test("the fields option limits what's read", () => {
  const parts = documentParts(post("p1", "Only this", "Not this"), {
    ...options,
    fields: ["title"],
  });
  expect(parts.map((p) => p.value)).toEqual(["Only this"]);
});

test("the text's fingerprint changes with the text", () => {
  const [a] = documentParts(post("p1", "One"), options);
  const [b] = documentParts(post("p1", "Two"), options);
  const [c] = documentParts(post("p2", "One"), options);
  expect(a?.fingerprint).not.toBe(b?.fingerprint);
  expect(a?.fingerprint).toBe(c?.fingerprint);
});
