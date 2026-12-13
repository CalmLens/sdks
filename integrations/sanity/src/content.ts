import { createHash } from "node:crypto";
import type { SanityDocument } from "./sanityApi.js";

/** One thing CalmLens reads from a document: its text, or one of its images. */
export interface DocumentPart {
  kind: "text" | "image";
  /** The text, or the image's asset document ID. */
  value: string;
  /** Identifies this exact text or image, so a later decision applies only while it's unchanged. */
  fingerprint: string;
}

/** Object types whose strings aren't readable content. */
const SKIPPED_TYPES = new Set(["slug", "reference", "crossDatasetReference", "geopoint"]);
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/;

export interface ContentOptions {
  /** Only these top-level fields are read; by default every field is. */
  fields?: string[];
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Walks a document's content: strings (Portable Text blocks as the text of their spans) and image
 * asset IDs. System fields (`_id`, `_key`, …), slugs, references and dates are left out.
 */
const walk = (value: unknown, text: string[], images: Set<string>) => {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed && !ISO_DATE.test(trimmed)) text.push(trimmed);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) walk(item, text, images);
    return;
  }
  if (!isObject(value)) return;
  const type = value._type;
  if (typeof type === "string" && SKIPPED_TYPES.has(type)) return;
  if (type === "block" && Array.isArray(value.children)) {
    const line = value.children
      .map((child) => (isObject(child) && typeof child.text === "string" ? child.text : ""))
      .join("")
      .trim();
    if (line) text.push(line);
    return;
  }
  const asset = value.asset;
  if (isObject(asset) && typeof asset._ref === "string" && asset._ref.startsWith("image-"))
    images.add(asset._ref);
  for (const [key, field] of Object.entries(value))
    if (!key.startsWith("_") && key !== "asset") walk(field, text, images);
};

const hash = (value: string) => createHash("sha256").update(value).digest("hex").slice(0, 32);

/** What CalmLens reads from a document: all its text as one part, and each image. */
export const documentParts = (
  document: SanityDocument,
  options: ContentOptions & { images: boolean },
): DocumentPart[] => {
  const text: string[] = [];
  const images = new Set<string>();
  for (const [key, value] of Object.entries(document))
    if (!key.startsWith("_") && (!options.fields || options.fields.includes(key)))
      walk(value, text, images);
  const parts: DocumentPart[] = [];
  const joined = text.join("\n");
  if (joined) parts.push({ kind: "text", value: joined, fingerprint: `text-${hash(joined)}` });
  if (options.images)
    for (const id of images) parts.push({ kind: "image", value: id, fingerprint: id });
  return parts;
};
