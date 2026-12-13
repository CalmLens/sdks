import { createHash } from "node:crypto";
import type { Entity } from "./contentfulApi.js";

/** One thing CalmLens reads from an entry or asset: its text, or an asset's file. */
export interface EntityPart {
  kind: "text" | "file";
  /** The text, or the file's URL. */
  value: string;
  /** Identifies this exact text or file, so a later decision applies only while it's unchanged. */
  fingerprint: string;
}

export interface ContentOptions {
  /** Only these fields are read; by default every field is. */
  fields?: string[];
  /** Whether asset files (images and video) are moderated. */
  files: boolean;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The text of a Rich Text node: its text nodes' values, one line per block. */
const richText = (node: Record<string, unknown>): string => {
  if (node.nodeType === "text") return typeof node.value === "string" ? node.value : "";
  const children = Array.isArray(node.content) ? node.content.filter(isObject) : [];
  const inline = children.every(
    (child) => child.nodeType === "text" || child.nodeType === "hyperlink",
  );
  return children
    .map(richText)
    .filter(Boolean)
    .join(inline ? "" : "\n");
};

/** Collects readable text: strings, Rich Text and JSON objects' strings, but not links or dates. */
const walk = (value: unknown, text: string[]) => {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed && !ISO_DATE.test(trimmed)) text.push(trimmed);
  } else if (Array.isArray(value)) for (const item of value) walk(item, text);
  else if (isObject(value)) {
    if (isObject(value.sys) && value.sys.type === "Link") return;
    if (value.nodeType === "document") {
      const line = richText(value).trim();
      if (line) text.push(line);
      return;
    }
    for (const field of Object.values(value)) walk(field, text);
  }
};

const hash = (value: string) => createHash("sha256").update(value).digest("hex").slice(0, 32);

/**
 * What CalmLens reads from an entry or asset: the text of its fields in every locale as one part,
 * and each image or video file of an asset.
 */
export const entityParts = (entity: Entity, options: ContentOptions): EntityPart[] => {
  const text: string[] = [];
  const files = new Set<string>();
  for (const [field, locales] of Object.entries(entity.fields ?? {})) {
    if (options.fields && !options.fields.includes(field)) continue;
    if (entity.sys.type === "Asset" && field === "file") {
      for (const file of Object.values(locales ?? {}))
        if (
          isObject(file) &&
          typeof file.url === "string" &&
          typeof file.contentType === "string" &&
          /^(image|video)\//.test(file.contentType)
        )
          files.add(file.url.startsWith("//") ? `https:${file.url}` : file.url);
      continue;
    }
    for (const value of Object.values(locales ?? {})) walk(value, text);
  }
  const parts: EntityPart[] = [];
  const joined = text.join("\n");
  if (joined) parts.push({ kind: "text", value: joined, fingerprint: `text-${hash(joined)}` });
  if (options.files)
    for (const url of files)
      parts.push({ kind: "file", value: url, fingerprint: `file-${hash(url)}` });
  return parts;
};
