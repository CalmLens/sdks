// `calmlens comments import`: converts OpenWeb, Disqus and WordPress comment exports to
// CalmLens Comments import lines, parents before replies, and sends them in batches with resume.

import { readFile, rm, writeFile } from "node:fs/promises";
import {
  AUTHOR_NAME_MAX_LENGTH,
  DISCUSSION_IMPORT_MAX_LINES,
  type DiscussionImportLine,
  type DiscussionImportResult,
  POST_BODY_MAX_LENGTH,
  THREAD_KEY_MAX_LENGTH,
} from "../contract/Discussions.js";

export type { DiscussionImportLine, DiscussionImportResult };

export const COMMENT_IMPORT_SOURCES = ["openweb", "disqus", "wordpress"] as const;
export type CommentImportSource = (typeof COMMENT_IMPORT_SOURCES)[number];

/** What a conversion produced, and what it left out or changed and why. */
export interface CommentConversion {
  lines: DiscussionImportLine[];
  /**
   * Entries that aren't comments (pingbacks, trackbacks), WordPress spam and replies to it, or
   * entries without an ID, thread or time.
   */
  skipped: number;
  /** Replies whose parent isn't in the export, imported as top-level comments. */
  orphans: number;
  /** Comments with no text, imported as deleted placeholders so their replies keep their place. */
  empty: number;
  /**
   * IDs of comments longer than the 5,000 characters a comment may have: cut to fit when the
   * conversion was asked to `truncate`, else left whole, which the API refuses.
   */
  tooLong: string[];
  /** What the export holds that the conversion couldn't read as intended, such as statuses. */
  warnings: string[];
}

/** Options for a conversion. */
export interface CommentConversionOptions {
  /** Cut comments over 5,000 characters to fit, rather than leaving them for the caller to refuse. */
  truncate?: boolean;
  /** Thread namespace within the project for every imported line. */
  namespace?: string;
}

/** One export file's comments as it lists them, before they are ordered. */
interface ExportLines {
  lines: DiscussionImportLine[];
  skipped: number;
  warnings?: string[];
}

// ------ Text

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
};

/** Decodes XML and HTML character references. */
export const decodeEntities = (text: string): string =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, name: string) => {
    if (name[0] === "#") {
      const code =
        name[1] === "x" || name[1] === "X"
          ? Number.parseInt(name.slice(2), 16)
          : Number.parseInt(name.slice(1), 10);
      return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return ENTITIES[name.toLowerCase()] ?? match;
  });

/** CalmLens's signed test inputs (`<!calmlens-test …>`), which look like markup but are text. */
const TEST_CODE = /<!calmlens-\s*test\s+[A-Za-z0-9_\s-]{33,16384}>/g;
/** Elements that start a new block of text. */
const BLOCK_TAG =
  /<\/?(p|div|blockquote|pre|li|ul|ol|dl|dt|dd|h[1-6]|table|tr|section|article|figure|hr)\b[^>]*>/gi;

/**
 * A comment's HTML as plain text: links keep their address, blocks (paragraphs, quotes, lists,
 * code) become paragraphs, breaks become lines, other tags are dropped. Signed test inputs stay.
 */
export const htmlToText = (html: string): string => {
  const codes: string[] = [];
  const text = decodeEntities(
    html
      .replace(TEST_CODE, (code) => `\u0000${codes.push(code) - 1}\u0000`)
      .replace(
        /<a\s[^>]*href=(["'])(https?:\/\/[^"']+)\1[^>]*>([\s\S]*?)<\/a>/gi,
        (_, _quote: string, url: string, label: string) => {
          const text = label.replace(/<[^>]*>/g, "").trim();
          return !text || text === url ? url : `${text} (${url})`;
        },
      )
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(BLOCK_TAG, "\n\n")
      .replace(/<[^>]*>/g, ""),
  );
  return text
    .replace(/\u0000(\d+)\u0000/g, (_, index: string) => codes[Number(index)] ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
};

/** Cuts `text` to `max` UTF-16 code units, as the API counts length, without splitting a character. */
const clip = (text: string, max: number) => {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut;
};

const httpUrl = (value: string | undefined) => {
  const url = value?.trim();
  return url && /^https?:\/\//i.test(url) && url.length <= 2048 ? url : null;
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const email = (value: string | undefined) => {
  const address = value?.trim().toLowerCase();
  return address && EMAIL.test(address) && address.length <= 320 ? address : null;
};

/** A time from epoch seconds, milliseconds or a date string; undefined when unreadable. */
export const parseTime = (value: string | undefined): number | undefined => {
  const text = value?.trim();
  if (!text) return undefined;
  if (/^\d+(\.\d+)?$/.test(text)) {
    const number = Number(text);
    return Math.round(number < 1e11 ? number * 1000 : number);
  }
  // WordPress's GMT dates have no zone: `2024-03-01 09:30:00`.
  const time = Date.parse(
    /^\d{4}-\d\d-\d\d \d\d:\d\d(:\d\d)?$/.test(text) ? `${text.replace(" ", "T")}Z` : text,
  );
  return Number.isNaN(time) ? undefined : time;
};

/** Builds a line, fitting each field to the import's limits. */
const line = (fields: {
  id: string;
  parentId: string | null;
  threadKey: string;
  url?: string;
  title?: string;
  threadStatus?: "open" | "closed";
  /** Left out for a guest known only by their email address. */
  authorId: string | null;
  authorName: string;
  authorEmail?: string;
  body: string;
  createdAt: number;
  status: DiscussionImportLine["status"];
}): DiscussionImportLine => {
  const title = fields.title?.trim();
  const thread: DiscussionImportLine["thread"] & { status?: "open" | "closed" } = {
    key: clip(fields.threadKey.trim(), THREAD_KEY_MAX_LENGTH),
    url: httpUrl(fields.url),
    title: title ? clip(title, 300) : null,
    ...(fields.threadStatus ? { status: fields.threadStatus } : {}),
  };
  return {
    id: clip(fields.id, 256),
    parentId: fields.parentId ? clip(fields.parentId, 256) : null,
    thread,
    author: {
      ...(fields.authorId ? { id: clip(fields.authorId, 256) } : {}),
      name: clip(fields.authorName.trim(), AUTHOR_NAME_MAX_LENGTH),
      email: email(fields.authorEmail),
    },
    body: fields.body,
    createdAt: fields.createdAt,
    status: fields.status,
  };
};

/**
 * An author ID for a guest without a user ID: none when their email address is known, so their
 * comments belong to whoever signs in with a code sent to it; else grouped by normalised name
 * (with unnamed or generic anonymous commenters sharing one author).
 */
const guestAuthorId = (source: "disqus" | "openweb", name: string, address: string | undefined) => {
  if (email(address)) return null;
  const normalized = name.trim().toLowerCase().replace(/\s+/g, " ");
  if (!normalized || normalized === "anonymous" || normalized === "guest") {
    return `${source}-guest:anonymous`;
  }
  return clip(`${source}-guest:${normalized}`, 256);
};

/**
 * Orders lines parents before replies (each thread's comments oldest first) and makes replies to
 * comments missing from the export top-level.
 */
export const orderParentsFirst = (lines: DiscussionImportLine[]): CommentConversion => {
  const byId = new Map(lines.map((entry) => [entry.id, entry]));
  const children = new Map<string | null, DiscussionImportLine[]>();
  let orphans = 0;
  for (const entry of lines) {
    let parent = entry.parentId ?? null;
    if (parent !== null && (!byId.has(parent) || parent === entry.id)) {
      entry.parentId = null;
      parent = null;
      orphans++;
    }
    const siblings = children.get(parent) ?? [];
    siblings.push(entry);
    children.set(parent, siblings);
  }
  for (const siblings of children.values()) {
    siblings.sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }
  const ordered: DiscussionImportLine[] = [];
  const placed = new Set<string>();
  const stack = [...(children.get(null) ?? [])].reverse();
  while (stack.length) {
    const entry = stack.pop()!;
    if (placed.has(entry.id)) continue;
    placed.add(entry.id);
    ordered.push(entry);
    stack.push(...[...(children.get(entry.id) ?? [])].reverse());
  }
  // A cycle of replies has no top-level comment: its comments become top-level.
  for (const entry of lines) {
    if (placed.has(entry.id)) continue;
    entry.parentId = null;
    orphans++;
    placed.add(entry.id);
    ordered.push(entry);
  }
  return { lines: ordered, skipped: 0, orphans, empty: 0, tooLong: [], warnings: [] };
};

// ------ CSV (OpenWeb)

/** Parses RFC 4180 CSV: quoted fields may hold commas, quotes (doubled) and line breaks. */
export const parseCsv = (text: string): string[][] => {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const source = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quoted) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += char;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => cell.trim()));
};

/**
 * Column names each field may have in an OpenWeb export, compared without case, spaces or
 * punctuation (`MessageID`, `message_id` and `Message ID` match alike).
 */
const OPENWEB_COLUMNS = {
  id: ["messageid", "commentid", "id"],
  parentId: ["parentid", "parentmessageid", "parentcommentid", "replyto", "inreplyto"],
  rootId: ["rootcommentid", "rootmessageid", "rootid", "rootcomment"],
  type: ["type", "messagetype"],
  thread: ["postid", "articleid", "conversationid", "threadid"],
  url: ["posturl", "articleurl", "url", "link"],
  title: ["posttitle", "articletitle", "title"],
  authorId: ["userid", "authorid", "ssoprimarykey", "primarykey"],
  authorName: ["displayname", "userdisplayname", "username", "authorname", "nickname", "name"],
  email: ["email", "useremail", "authoremail"],
  body: ["content", "text", "message", "body", "commenttext", "messagetext"],
  createdAt: ["writtenat", "createdat", "created", "timestamp", "time", "date", "postedat"],
  status: ["messagestatus", "status", "state", "moderationstatus", "commentstatus"],
  deleted: ["deleted", "isdeleted"],
} as const;

const normalizeColumn = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

/** OpenWeb statuses, by what they make of a comment. */
const OPENWEB_PUBLISHED = /^(approved?|published|active|visible|live|ok)$/i;
const OPENWEB_REMOVED = /reject|remov|spam|block|hidden|declin|pending|held|hold|flag/i;
const OPENWEB_DELETED = /delet/i;

/** OpenWeb's content is plain text, HTML, or a JSON list of `{ type, text }` parts. */
const openWebBody = (content: string) => {
  const trimmed = content.trim();
  if (trimmed.startsWith("[")) {
    try {
      const parts = JSON.parse(trimmed) as { text?: unknown; type?: unknown }[];
      if (Array.isArray(parts)) {
        return htmlToText(
          parts
            .map((part) => (typeof part?.text === "string" ? part.text : ""))
            .filter(Boolean)
            .join("\n\n"),
        );
      }
    } catch {
      // Not JSON: the content itself.
    }
  }
  return htmlToText(trimmed);
};

/** Reads an OpenWeb comments export (CSV, one comment per row, with a header row). */
const readOpenWeb = (text: string): ExportLines => {
  const [header, ...rows] = parseCsv(text);
  if (!header) return { lines: [], skipped: 0 };
  const names = header.map(normalizeColumn);
  const column = (field: keyof typeof OPENWEB_COLUMNS) => {
    for (const candidate of OPENWEB_COLUMNS[field]) {
      const index = names.indexOf(candidate);
      if (index !== -1) return index;
    }
    return -1;
  };
  const columns = Object.fromEntries(
    Object.keys(OPENWEB_COLUMNS).map((field) => [
      field,
      column(field as keyof typeof OPENWEB_COLUMNS),
    ]),
  ) as Record<keyof typeof OPENWEB_COLUMNS, number>;
  for (const required of ["id", "thread", "body", "createdAt"] as const) {
    if (columns[required] === -1) {
      throw new Error(
        `The OpenWeb export has no ${required} column (looked for ${OPENWEB_COLUMNS[required].join(", ")}). Its columns: ${header.join(", ")}.`,
      );
    }
  }
  const lines: DiscussionImportLine[] = [];
  let skipped = 0;
  const warnings: string[] = [];
  if (columns.authorName === -1)
    warnings.push(
      `The OpenWeb export has no author name column (looked for ${OPENWEB_COLUMNS.authorName.join(", ")}), so guest authors without a name are imported as anonymous.`,
    );
  if (columns.status === -1 && columns.deleted === -1)
    warnings.push(
      `The OpenWeb export has no status column (looked for ${OPENWEB_COLUMNS.status.join(", ")}), so every comment is imported as published.`,
    );
  const unknownStatuses = new Map<string, number>();
  for (const row of rows) {
    const cell = (field: keyof typeof OPENWEB_COLUMNS) =>
      columns[field] === -1 ? "" : (row[columns[field]] ?? "").trim();
    const id = cell("id");
    const threadKey = cell("thread");
    const createdAt = parseTime(cell("createdAt"));
    if (!id || !threadKey || createdAt === undefined) {
      skipped++;
      continue;
    }
    // A reply names its parent, or failing that the comment it is under.
    const isReply = /reply/i.test(cell("type"));
    const parentId =
      cell("parentId") || (isReply && cell("rootId") !== id ? cell("rootId") : "") || null;
    const status = cell("status");
    const deleted = /^(true|1|yes)$/i.test(cell("deleted"));
    const name = cell("authorName");
    lines.push(
      line({
        id,
        parentId,
        threadKey,
        url: cell("url"),
        title: cell("title"),
        authorId: cell("authorId") || guestAuthorId("openweb", name, cell("email")),
        authorName: name,
        authorEmail: cell("email"),
        body: openWebBody(cell("body")),
        createdAt,
        status:
          deleted || OPENWEB_DELETED.test(status)
            ? "deleted"
            : OPENWEB_REMOVED.test(status)
              ? "removed"
              : "published",
      }),
    );
    if (
      status &&
      !OPENWEB_PUBLISHED.test(status) &&
      !OPENWEB_REMOVED.test(status) &&
      !OPENWEB_DELETED.test(status)
    )
      unknownStatuses.set(status, (unknownStatuses.get(status) ?? 0) + 1);
  }
  for (const [status, count] of unknownStatuses)
    warnings.push(`Imported ${count} comments with the unknown status "${status}" as published.`);
  return { lines, skipped, warnings };
};

// ------ XML (Disqus and WordPress)

export interface XmlElement {
  name: string;
  attributes: Record<string, string>;
  children: XmlElement[];
  /** The element's own text and CDATA, decoded, without its children's. */
  text: string;
}

/**
 * Parses an XML document into elements: enough for Disqus and WordPress exports (elements,
 * attributes, text, CDATA, comments, declarations and processing instructions; no DTDs).
 */
export const parseXml = (source: string): XmlElement => {
  const root: XmlElement = { name: "#document", attributes: {}, children: [], text: "" };
  const stack = [root];
  const pattern =
    /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/([^\s>]+)\s*>|<([^\s/>!?]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/gy;
  let position = 0;
  while (position < source.length) {
    pattern.lastIndex = position;
    const match = pattern.exec(source);
    if (!match) throw new Error(`The XML couldn't be read at character ${position}`);
    position = pattern.lastIndex;
    const current = stack.at(-1)!;
    const [, cdata, closing, opening, attributes, selfClosing, text] = match;
    if (cdata !== undefined) current.text += cdata;
    else if (text !== undefined) current.text += decodeEntities(text);
    else if (closing !== undefined) {
      if (current.name !== closing) throw new Error(`Unexpected </${closing}> in the XML`);
      stack.pop();
    } else if (opening !== undefined) {
      const element: XmlElement = { name: opening, attributes: {}, children: [], text: "" };
      for (const [, name, double, single] of (attributes ?? "").matchAll(
        /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g,
      )) {
        element.attributes[name!] = decodeEntities(double ?? single ?? "");
      }
      current.children.push(element);
      if (!selfClosing) stack.push(element);
    }
  }
  if (stack.length > 1) throw new Error(`<${stack.at(-1)!.name}> isn't closed in the XML`);
  return root;
};

const child = (element: XmlElement | undefined, name: string) =>
  element?.children.find((node) => node.name === name);
const childText = (element: XmlElement | undefined, name: string) =>
  child(element, name)?.text.trim() ?? "";
const descendants = function* (element: XmlElement, name: string): Generator<XmlElement> {
  for (const node of element.children) {
    if (node.name === name) yield node;
    yield* descendants(node, name);
  }
};

/** Reads a Disqus export. */
const readDisqus = (xml: string): ExportLines => {
  const document = parseXml(xml);
  const disqus = document.children.find((node) => node.name === "disqus") ?? document;
  const threads = new Map<string, { key: string; url: string; title: string; status?: "closed" }>();
  for (const thread of disqus.children.filter((node) => node.name === "thread")) {
    const id = thread.attributes["dsq:id"];
    if (!id) continue;
    const url = childText(thread, "link");
    threads.set(id, {
      key: childText(thread, "id") || url || id,
      url,
      title: childText(thread, "title"),
      ...(childText(thread, "isClosed") === "true" ? { status: "closed" as const } : {}),
    });
  }
  const lines: DiscussionImportLine[] = [];
  let skipped = 0;
  let missingThread = 0;
  for (const post of disqus.children.filter((node) => node.name === "post")) {
    const id = post.attributes["dsq:id"];
    const thread = threads.get(child(post, "thread")?.attributes["dsq:id"] ?? "");
    const createdAt = parseTime(childText(post, "createdAt"));
    if (!id || !thread || createdAt === undefined) {
      if (!thread) missingThread++;
      skipped++;
      continue;
    }
    const author = child(post, "author");
    const name = childText(author, "name");
    const username = childText(author, "username");
    const address = childText(author, "email");
    const anonymous = childText(author, "isAnonymous") === "true";
    lines.push(
      line({
        id,
        parentId: child(post, "parent")?.attributes["dsq:id"] || null,
        threadKey: thread.key,
        url: thread.url,
        title: thread.title,
        threadStatus: thread.status,
        authorId: email(address)
          ? null
          : username && !anonymous
            ? `disqus:${username}`
            : guestAuthorId("disqus", name || username, address),
        authorName: name || username,
        authorEmail: address,
        body: htmlToText(child(post, "message")?.text ?? ""),
        createdAt,
        status:
          childText(post, "isDeleted") === "true"
            ? "deleted"
            : childText(post, "isSpam") === "true"
              ? "removed"
              : "published",
      }),
    );
  }
  const warnings: string[] = [];
  if (missingThread)
    warnings.push(
      `Disqus posts without a matching thread: ${missingThread}. Each post needs a <thread dsq:id="…"/> reference matching a thread in the export.`,
    );
  if (skipped > missingThread)
    warnings.push("Check the dsq:id and createdAt values on the skipped Disqus posts.");
  return { lines, skipped, warnings };
};

/** WordPress's comment statuses: approved, held (`0`) and trash. Spam is left out. */
const WORDPRESS_STATUS: Record<string, DiscussionImportLine["status"]> = {
  "1": "published",
  approve: "published",
  "0": "removed",
  hold: "removed",
  trash: "deleted",
  "post-trashed": "deleted",
};

/**
 * A WordPress commenter's ID, the same as the CalmLens WordPress plugin's: its sign-in tokens name
 * users `wp-user-<ID>`, so imported comments are theirs when they sign in. A guest with an email
 * address has none, so their comments belong to whoever signs in with a code sent to it; a guest
 * without one is one commenter per comment.
 */
export const wordPressCommenterId = (userId: string, address: string, commentId: string) => {
  if (userId && userId !== "0") return `wp-user-${userId}`;
  return email(address) ? null : `wp-comment-${commentId}`;
};

/**
 * Reads a WordPress export's posts' comments, without pingbacks and trackbacks, and without spam
 * and replies to it, as the CalmLens WordPress plugin imports them.
 */
const readWordPress = (xml: string): ExportLines => {
  const document = parseXml(xml);
  const lines: DiscussionImportLine[] = [];
  const spam = new Set<string>();
  let skipped = 0;
  for (const item of descendants(document, "item")) {
    const postId = childText(item, "wp:post_id");
    const comments = item.children.filter((node) => node.name === "wp:comment");
    for (const comment of comments) {
      const id = childText(comment, "wp:comment_id");
      const type = childText(comment, "wp:comment_type");
      const createdAt =
        parseTime(childText(comment, "wp:comment_date_gmt")) ??
        parseTime(childText(comment, "wp:comment_date"));
      if (!postId || !id || createdAt === undefined || (type && type !== "comment")) {
        skipped++;
        continue;
      }
      if (childText(comment, "wp:comment_approved") === "spam") {
        spam.add(id);
        continue;
      }
      const parent = childText(comment, "wp:comment_parent");
      const userId = childText(comment, "wp:comment_user_id");
      const name = childText(comment, "wp:comment_author");
      const address = childText(comment, "wp:comment_author_email");
      lines.push(
        line({
          id,
          parentId: parent && parent !== "0" ? parent : null,
          threadKey: postId,
          url: childText(item, "link"),
          title: htmlToText(childText(item, "title")),
          authorId: wordPressCommenterId(userId, address, id),
          authorName: name,
          authorEmail: address,
          body: htmlToText(child(comment, "wp:comment_content")?.text ?? ""),
          createdAt,
          status: WORDPRESS_STATUS[childText(comment, "wp:comment_approved")] ?? "removed",
        }),
      );
    }
  }
  // Replies to spam, and their replies, go with it.
  const byId = new Map(lines.map((entry) => [entry.id, entry]));
  const leftOut = (entry: DiscussionImportLine, seen = new Set<string>()): boolean => {
    const parent = entry.parentId;
    if (!parent || seen.has(entry.id)) return false;
    if (spam.has(parent)) return true;
    seen.add(entry.id);
    const parentLine = byId.get(parent);
    return parentLine !== undefined && leftOut(parentLine, seen);
  };
  const kept = lines.filter((entry) => !leftOut(entry));
  return { lines: kept, skipped: skipped + spam.size + lines.length - kept.length };
};

const READERS: Record<CommentImportSource, (text: string) => ExportLines> = {
  openweb: (text) => readOpenWeb(text),
  disqus: (xml) => readDisqus(xml),
  wordpress: (xml) => readWordPress(xml),
};

/** Converts an OpenWeb export (CSV), parents before replies. */
export const convertOpenWeb = (
  text: string,
  options?: CommentConversionOptions,
): CommentConversion => convertComments("openweb", [text], options);

/** Converts a Disqus export (XML with `<thread>` and `<post>` elements), parents before replies. */
export const convertDisqus = (xml: string, options?: CommentConversionOptions): CommentConversion =>
  convertComments("disqus", [xml], options);

/** Converts a WordPress export (WXR), parents before replies; pingbacks and trackbacks are skipped. */
export const convertWordPress = (
  xml: string,
  options?: CommentConversionOptions,
): CommentConversion => convertComments("wordpress", [xml], options);

/**
 * Converts each export file and merges them, such as OpenWeb's export windows, then orders them
 * once: a reply in one file to a comment in another keeps its parent.
 */
export const convertComments = (
  source: CommentImportSource,
  texts: string[],
  options: CommentConversionOptions = {},
): CommentConversion => {
  const read = texts.map(READERS[source]);
  const namespace = options.namespace?.trim() || undefined;
  // One comment can be in two overlapping windows: the later file's copy wins.
  const lines = new Map<string, DiscussionImportLine>();
  for (const file of read) {
    for (const entry of file.lines) {
      lines.set(entry.id, namespace ? { ...entry, thread: { ...entry.thread, namespace } } : entry);
    }
  }
  let empty = 0;
  const tooLong: string[] = [];
  for (const entry of lines.values()) {
    if (entry.status !== "deleted" && !entry.body.trim()) {
      entry.status = "deleted";
      entry.body = "";
      empty++;
    } else if (entry.status === "deleted") entry.body = "";
    if (entry.body.length > POST_BODY_MAX_LENGTH) {
      tooLong.push(entry.id);
      if (options.truncate) entry.body = clip(entry.body, POST_BODY_MAX_LENGTH);
    }
  }
  const merged = orderParentsFirst([...lines.values()]);
  return {
    lines: merged.lines,
    skipped: read.reduce((total, file) => total + file.skipped, 0),
    orphans: merged.orphans,
    empty,
    tooLong,
    warnings: [...new Set(read.flatMap((file) => file.warnings ?? []))],
  };
};

// ------ Sending

/** Progress saved beside the first export, so an interrupted import resumes where it stopped. */
interface ImportState {
  project: string;
  from: CommentImportSource;
  namespace?: string | null;
  lines: number;
  /** The first line id of the conversion, to tell a changed export from the same one. */
  first: string | null;
  done: number;
  /** What every batch sent so far gave, across interrupted runs. */
  totals: {
    imported: number;
    updated: number;
    skipped: number;
    failed: DiscussionImportResult["failed"];
  };
}

export const importStatePath = (file: string) => `${file}.calmlens-import.json`;

/** Sends one batch; the CLI's client in practice. */
export type SendCommentBatch = (body: {
  posts: DiscussionImportLine[];
  classify?: boolean;
  update?: boolean;
}) => Promise<DiscussionImportResult>;

/** Comments a batch sends when each is moderated: moderating 1,000 takes too long for one request. */
export const CLASSIFY_BATCH_SIZE = 100;

/**
 * Sends `lines` in batches of up to 1,000 (100 with `classify`), saving progress after each to `statePath`. A run with
 * the same project, source and lines resumes after the last batch sent; the state is removed once
 * every batch is in. Posts the project already has are skipped by the API, so resending a batch
 * is harmless. The totals and failures returned cover every batch, including those an earlier,
 * interrupted run sent.
 */
export const sendCommentImport = async (options: {
  project: string;
  from: CommentImportSource;
  namespace?: string;
  lines: DiscussionImportLine[];
  classify?: boolean;
  update?: boolean;
  statePath: string;
  send: SendCommentBatch;
  batchSize?: number;
  onBatch?: (progress: { done: number; total: number; result: DiscussionImportResult }) => void;
}): Promise<{
  imported: number;
  updated: number;
  skipped: number;
  failed: DiscussionImportResult["failed"];
  resumedAt: number;
}> => {
  const batchSize = Math.min(
    options.batchSize ?? (options.classify ? CLASSIFY_BATCH_SIZE : DISCUSSION_IMPORT_MAX_LINES),
    DISCUSSION_IMPORT_MAX_LINES,
  );
  const first = options.lines[0]?.id ?? null;
  const namespace = options.namespace?.trim() || null;
  let state: ImportState = {
    project: options.project,
    from: options.from,
    ...(namespace ? { namespace } : {}),
    lines: options.lines.length,
    first,
    done: 0,
    totals: { imported: 0, updated: 0, skipped: 0, failed: [] },
  };
  try {
    const saved = JSON.parse(await readFile(options.statePath, "utf8")) as ImportState;
    if (
      saved.project === state.project &&
      saved.from === state.from &&
      (saved.namespace ?? null) === namespace &&
      saved.lines === state.lines &&
      saved.first === state.first &&
      Number.isInteger(saved.done) &&
      Number.isInteger(saved.totals?.updated) &&
      Array.isArray(saved.totals?.failed)
    ) {
      state = saved;
    }
  } catch {
    // No saved progress: start at the beginning.
  }
  const resumedAt = state.done;
  while (state.done < options.lines.length) {
    const posts = options.lines.slice(state.done, state.done + batchSize);
    const result = await options.send({
      posts,
      ...(options.classify ? { classify: true } : {}),
      ...(options.update ? { update: true } : {}),
    });
    state = {
      ...state,
      done: state.done + posts.length,
      totals: {
        imported: state.totals.imported + result.imported,
        updated: state.totals.updated + result.updated,
        skipped: state.totals.skipped + result.skipped,
        failed: [...state.totals.failed, ...result.failed],
      },
    };
    await writeFile(options.statePath, `${JSON.stringify(state)}\n`);
    options.onBatch?.({ done: state.done, total: options.lines.length, result });
  }
  await rm(options.statePath, { force: true });
  return { ...state.totals, resumedAt };
};
