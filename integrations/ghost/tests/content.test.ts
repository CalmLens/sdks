import { expect, test } from "bun:test";
import { htmlToText, postImages, postText } from "../src/content.js";

test("post HTML becomes the text readers see", () => {
  expect(
    htmlToText(
      '<h2>Title</h2><p>One &amp; two&nbsp;<a href="https://example.com">link</a></p><script>alert(1)</script><!--kg-card-begin: html--><ul><li>Item</li></ul><figure><img src="a.png" alt="A cat"><figcaption>Caption &#x2764;</figcaption></figure>',
    ),
  ).toBe("Title\nOne & two link (https://example.com)\nItem\nA cat\nCaption ❤");
});

test("a post's text includes its title, excerpt and feature image text", () => {
  expect(
    postText({
      id: "p",
      status: "published",
      updated_at: "",
      title: "Title",
      custom_excerpt: "Excerpt",
      html: "<p>Body</p>",
      feature_image_alt: "Alt",
      feature_image_caption: "<span>Caption</span>",
    }),
  ).toBe("Title\nExcerpt\nBody\nAlt\nCaption");
});

test("a post's images are its feature image and absolute body images, once each", () => {
  expect(
    postImages({
      id: "p",
      status: "published",
      updated_at: "",
      feature_image: "https://x.test/a.png",
      html: '<img src="https://x.test/a.png"><img src="https://x.test/b.png?w=1&amp;h=2"><img src="/relative.png">',
    }),
  ).toEqual(["https://x.test/a.png", "https://x.test/b.png?w=1&h=2"]);
});
