import { createHash } from "node:crypto";
import type { GhostPost } from "./ghostAdmin.js";

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

const decode = (text: string) =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
    if (entity[0] === "#") {
      const code =
        entity[1]?.toLowerCase() === "x"
          ? Number.parseInt(entity.slice(2), 16)
          : Number(entity.slice(1));
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match;
    }
    return ENTITIES[entity.toLowerCase()] ?? match;
  });

/**
 * The text readers see in post HTML: block elements on their own lines, scripts and styles left
 * out, image alternative text kept, and link URLs after their text.
 */
export const htmlToText = (html: string): string =>
  decode(
    html
      .replace(/<(script|style|template)\b[\s\S]*?<\/\1\s*>/gi, "")
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<img\b[^>]*?\balt\s*=\s*"([^"]*)"[^>]*>/gi, "\n$1\n")
      .replace(/<a\b[^>]*?\bhref\s*=\s*"(https?:[^"]*)"[^>]*>([\s\S]*?)<\/a\s*>/gi, "$2 ($1)")
      .replace(
        /<\/?(p|div|br|h[1-6]|li|ul|ol|blockquote|figure|figcaption|pre|hr|tr|table|section|article|header|footer|aside)\b[^>]*>/gi,
        "\n",
      )
      .replace(/<[^>]+>/g, ""),
  )
    .split("\n")
    .map((line) => line.replace(/[ \t\r\f\v]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");

/** The text CalmLens reads from a post: title, excerpt, body and feature image text. */
export const postText = (post: GhostPost): string =>
  [
    post.title,
    post.custom_excerpt,
    post.html ? htmlToText(post.html) : null,
    post.feature_image_alt,
    post.feature_image_caption ? htmlToText(post.feature_image_caption) : null,
  ]
    .filter((part): part is string => typeof part === "string" && part.trim() !== "")
    .join("\n");

/** The images a post shows: its feature image and the images in its body, once each. */
export const postImages = (post: GhostPost): string[] => {
  const urls = new Set<string>();
  if (post.feature_image) urls.add(post.feature_image);
  for (const match of (post.html ?? "").matchAll(/<img\b[^>]*?\bsrc\s*=\s*"([^"]+)"/gi)) {
    const url = decode(match[1]!);
    if (/^https?:\/\//i.test(url)) urls.add(url);
  }
  return [...urls];
};

const fingerprint = (kind: "text" | "image", value: string) =>
  `${kind}-${createHash("sha256").update(value).digest("hex").slice(0, 32)}`;

/** One thing CalmLens moderates in a post: its text, or one of its images. */
export interface PostPart {
  kind: "text" | "image";
  /** The text, or the image URL. */
  value: string;
  /** Identifies this version of the part: a hash of the text, or of the image URL. */
  fingerprint: string;
}

/** The parts of a post CalmLens moderates. */
export const postParts = (post: GhostPost, { images }: { images: boolean }): PostPart[] => {
  const parts: PostPart[] = [];
  const text = postText(post);
  if (text) parts.push({ kind: "text", value: text, fingerprint: fingerprint("text", text) });
  if (images)
    for (const url of postImages(post))
      parts.push({ kind: "image", value: url, fingerprint: fingerprint("image", url) });
  return parts;
};
