import { expect, test } from "bun:test";
import { blocksText, extractText } from "../src/server/text";

test("Blocks text keeps each block on its own line, with links, list items and image text", () => {
  const text = blocksText([
    { type: "heading", level: 2, children: [{ type: "text", text: "Title" }] },
    {
      type: "paragraph",
      children: [
        { type: "text", text: "See " },
        { type: "link", url: "https://example.com", children: [{ type: "text", text: "this" }] },
      ],
    },
    {
      type: "list",
      format: "unordered",
      children: [
        { type: "list-item", children: [{ type: "text", text: "one" }] },
        {
          type: "list",
          children: [{ type: "list-item", children: [{ type: "text", text: "nested" }] }],
        },
      ],
    },
    { type: "image", image: { alternativeText: "A cat", caption: "Our cat" }, children: [] },
  ]);
  expect(text).toBe("Title\nSee this (https://example.com)\none\nnested\nA cat\nOur cat");
});

test("entry text covers text fields, components and dynamic zones, and skips other types", () => {
  const components = {
    "shared.quote": { body: { type: "text" } },
    "shared.seo": {
      description: { type: "string" },
      keywords: { type: "component", component: "shared.quote", repeatable: true },
    },
  } as const;
  const text = extractText(
    {
      title: { type: "string" },
      slug: { type: "uid" },
      email: { type: "email" },
      body: { type: "richtext" },
      seo: { type: "component", component: "shared.seo" },
      zone: { type: "dynamiczone", components: ["shared.quote"] },
    },
    {
      title: "Hello",
      slug: "hello",
      email: "a@example.com",
      body: "**Bold**",
      seo: { description: "Desc", keywords: [{ body: "k1" }, { body: "k2" }] },
      zone: [
        { __component: "shared.quote", body: "Quoted" },
        { __component: "unknown.x", body: "skip" },
      ],
    },
    { components: (uid) => components[uid as keyof typeof components] },
  );
  expect(text).toBe("Hello\n**Bold**\nDesc\nk1\nk2\nQuoted");
});

test("fields limits the text to the named top-level fields", () => {
  const text = extractText(
    { title: { type: "string" }, body: { type: "text" } },
    { title: "Hello", body: "Body" },
    { fields: ["body"], components: () => undefined },
  );
  expect(text).toBe("Body");
});
