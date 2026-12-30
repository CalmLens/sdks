// `calmlens media import --from cloudinary`: copies a Cloudinary media library into a CalmLens
// project. It reads a URL list or a CSV, or lists the account through Cloudinary's Admin API with
// the customer's own credentials from the environment (never stored), and uploads each asset
// through the server API with its folder, its public ID as `externalId` and its tags, in batches
// with resume.

import { createHash } from "node:crypto";
import { createWriteStream, openAsBlob } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { CalmLensError } from "../client/CalmLensError";
import type CalmLensServerClient from "../client/CalmLensServerClient";
import { parseCsv } from "./comments";

export const MEDIA_IMPORT_SOURCES = ["cloudinary"] as const;
export type MediaImportSource = (typeof MEDIA_IMPORT_SOURCES)[number];
export const MEDIA_VISIBILITIES = ["public", "private"] as const;
export type MediaVisibility = (typeof MEDIA_VISIBILITIES)[number];

/** One asset to copy: where to fetch it and what to call it. */
export interface MediaImportItem {
  /** A public URL CalmLens can fetch the original from. */
  url: string;
  /** Cloudinary's public ID, kept as the asset's `externalId` so a rerun skips it. */
  publicId: string;
  /** The folder path, such as `products/shoes`, or null for the project root. */
  folder: string | null;
  /** The asset's name in CalmLens: the public ID's last segment with its format. */
  name: string;
  tags: string[];
  /** Cloudinary's contextual metadata (`context.custom`), kept as metadata items. */
  context: Record<string, string>;
  /** The original's size, when the source says, to choose between a URL and a direct upload. */
  bytes?: number;
}

/** CalmLens fetches remote URLs of up to 10 MiB (images) and 20 MiB (other files) itself. */
export const REMOTE_URL_LIMIT_BYTES = { image: 10 * 1024 * 1024, other: 20 * 1024 * 1024 };

// ------ Reading a list

/** The last path segment, without its query. */
const lastSegment = (path: string) => path.split("/").filter(Boolean).pop() ?? "";

const splitFolder = (publicId: string) => {
  const slash = publicId.lastIndexOf("/");
  return slash === -1
    ? { folder: null, base: publicId }
    : { folder: publicId.slice(0, slash), base: publicId.slice(slash + 1) };
};

/** Whether a path segment is a Cloudinary version (`v1700000000`). */
const isVersion = (segment: string) => /^v\d+$/.test(segment);

/** Whether a path segment is a transformation (`c_fill,w_200`, `t_thumb`). */
const isTransformation = (segment: string) =>
  segment.split(",").every((part) => /^[a-z]{1,3}_[^/]*$/.test(part));

/**
 * The public ID, format and resource type of a Cloudinary delivery URL
 * (`https://res.cloudinary.com/<cloud>/<resource type>/upload/[transformations/][v123/]<public ID>.<format>`),
 * or undefined for any other URL. Raw files keep their extension in the public ID. `originalUrl`
 * is the same file without its transformations: the original, not a derivative.
 */
export const parseCloudinaryUrl = (
  value: string,
):
  | {
      publicId: string;
      format: string | null;
      resourceType: string;
      originalUrl: string;
    }
  | undefined => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  const segments = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  // A custom domain (CNAME) serves the same path without the cloud name.
  const start = url.hostname === "res.cloudinary.com" ? 1 : 0;
  const [resourceType, deliveryType, ...rest] = segments.slice(start);
  if (!resourceType || !["image", "video", "raw"].includes(resourceType) || !deliveryType) {
    return undefined;
  }
  if (!["upload", "private", "authenticated"].includes(deliveryType)) return undefined;
  // Everything before the version, or else every leading transformation, isn't the public ID.
  const versionIndex = rest.findIndex(isVersion);
  let idSegments = versionIndex === -1 ? rest : rest.slice(versionIndex + 1);
  if (versionIndex === -1) {
    while (idSegments.length > 1 && isTransformation(idSegments[0] as string)) {
      idSegments = idSegments.slice(1);
    }
  }
  const path = idSegments.join("/");
  if (!path) return undefined;
  const version = versionIndex === -1 ? [] : [rest[versionIndex] as string];
  const original = {
    resourceType,
    originalUrl: `${url.origin}/${[...segments.slice(0, start), resourceType, deliveryType, ...version, ...idSegments].map(encodeURIComponent).join("/")}`,
  };
  if (resourceType === "raw") return { publicId: path, format: null, ...original };
  const dot = path.lastIndexOf(".");
  return dot > path.lastIndexOf("/") && dot !== -1
    ? { publicId: path.slice(0, dot), format: path.slice(dot + 1), ...original }
    : { publicId: path, format: null, ...original };
};

const nameOf = (publicId: string, format: string | null) => {
  const base = splitFolder(publicId).base || "asset";
  return format && !base.toLowerCase().endsWith(`.${format.toLowerCase()}`)
    ? `${base}.${format}`
    : base;
};

/**
 * An item for a bare URL: a Cloudinary URL's original (without transformations) and own public
 * ID, else the URL and its path.
 */
export const itemFromUrl = (url: string): MediaImportItem => {
  const cloudinary = parseCloudinaryUrl(url);
  if (cloudinary) {
    return {
      url: cloudinary.originalUrl,
      publicId: cloudinary.publicId,
      folder: splitFolder(cloudinary.publicId).folder,
      name: nameOf(cloudinary.publicId, cloudinary.format),
      tags: [],
      context: {},
    };
  }
  const parsed = new URL(url);
  const path = parsed.pathname.split("/").filter(Boolean).map(decodeURIComponent).join("/");
  const name = lastSegment(path) || parsed.hostname;
  return { url, publicId: path || parsed.hostname, folder: null, name, tags: [], context: {} };
};

const normaliseHeader = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Splits Cloudinary's tag list, comma- or semicolon-separated (or a JSON array). */
const splitTags = (value: string | undefined): string[] => {
  const text = value?.trim();
  if (!text) return [];
  if (text.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean);
    } catch {
      // Not JSON: split it as a list.
    }
  }
  return text
    .split(/[,;|]/)
    .map((tag) => tag.trim())
    .filter(Boolean);
};

/** Cloudinary's context string, `key=value|key=value`, as a record. */
const parseContext = (value: string | undefined): Record<string, string> => {
  const context: Record<string, string> = {};
  for (const pair of value?.split("|") ?? []) {
    const equals = pair.indexOf("=");
    if (equals > 0) context[pair.slice(0, equals).trim()] = pair.slice(equals + 1).trim();
  }
  return context;
};

/**
 * Reads a URL list (one URL a line; blank lines and `#` comments ignored) or a CSV with a header,
 * such as a Cloudinary media library export. A CSV needs a `secure_url` or `url` column; it may
 * also have `public_id`, `asset_folder` or `folder`, `format`, `resource_type`, `tags`, `context`
 * and `bytes`. Lines that aren't HTTP(S) URLs are left out and counted.
 */
export const parseMediaList = (text: string): { items: MediaImportItem[]; skipped: number } => {
  const source = text.replace(/^﻿/, "");
  const firstLine = source.split(/\r?\n/, 1)[0]?.trim() ?? "";
  const isHttp = (value: string | undefined) => !!value && /^https?:\/\/\S+$/i.test(value.trim());
  if (isHttp(firstLine) || firstLine.startsWith("#") || firstLine === "") {
    let skipped = 0;
    const items: MediaImportItem[] = [];
    for (const raw of source.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      if (isHttp(line)) items.push(itemFromUrl(line));
      else skipped++;
    }
    return { items, skipped };
  }
  const [header = [], ...rows] = parseCsv(source);
  const columns = header.map(normaliseHeader);
  const column = (...names: string[]) => {
    for (const name of names) {
      const index = columns.indexOf(name);
      if (index !== -1) return index;
    }
    return -1;
  };
  const urlColumn = column("secureurl", "url");
  if (urlColumn === -1) {
    throw new Error("the CSV has no url or secure_url column");
  }
  const publicIdColumn = column("publicid");
  const folderColumn = column("assetfolder", "folder");
  const formatColumn = column("format");
  const tagsColumn = column("tags");
  const contextColumn = column("context");
  const bytesColumn = column("bytes");
  const cell = (row: string[], index: number) => (index === -1 ? undefined : row[index]?.trim());
  let skipped = 0;
  const items: MediaImportItem[] = [];
  for (const row of rows) {
    if (row.every((value) => !value.trim())) continue;
    const url = cell(row, urlColumn);
    if (!url || !isHttp(url)) {
      skipped++;
      continue;
    }
    const fromUrl = itemFromUrl(url);
    const publicId = cell(row, publicIdColumn) || fromUrl.publicId;
    const format = cell(row, formatColumn) || null;
    const folder = cell(row, folderColumn);
    const bytes = Number(cell(row, bytesColumn));
    items.push({
      url,
      publicId,
      folder: folder !== undefined ? folder || null : splitFolder(publicId).folder,
      name: format ? nameOf(publicId, format) : fromUrl.name,
      tags: splitTags(cell(row, tagsColumn)),
      context: parseContext(cell(row, contextColumn)),
      ...(Number.isFinite(bytes) && bytes > 0 ? { bytes } : {}),
    });
  }
  return { items, skipped };
};

// ------ Cloudinary's Admin API

/** The customer's Cloudinary account, read from the environment for this run only. */
export interface CloudinaryCredentials {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

/**
 * Reads `CLOUDINARY_URL` (`cloudinary://<key>:<secret>@<cloud name>`, as Cloudinary's console
 * shows it), or else `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET`.
 */
export const readCloudinaryCredentials = (
  env: Record<string, string | undefined>,
): CloudinaryCredentials | undefined => {
  const url = env.CLOUDINARY_URL?.trim();
  if (url) {
    const match = /^cloudinary:\/\/([^:]+):([^@]+)@([^/?#]+)/.exec(url);
    if (!match) return undefined;
    return {
      apiKey: decodeURIComponent(match[1] as string),
      apiSecret: decodeURIComponent(match[2] as string),
      cloudName: match[3] as string,
    };
  }
  const cloudName = env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = env.CLOUDINARY_API_SECRET?.trim();
  return cloudName && apiKey && apiSecret ? { cloudName, apiKey, apiSecret } : undefined;
};

/** The resource types a Cloudinary account holds, imported in this order. */
export const CLOUDINARY_RESOURCE_TYPES = ["image", "video", "raw"] as const;

interface CloudinaryResource {
  public_id: string;
  format?: string;
  resource_type?: string;
  secure_url: string;
  bytes?: number;
  folder?: string;
  asset_folder?: string;
  tags?: string[];
  context?: { custom?: Record<string, unknown> };
}

/** One page of a source, with the cursor that lists it again on a resumed run. */
export interface MediaImportPage {
  /** Where this page starts: pass it back to `pages` to list this page again. */
  cursor: string | null;
  items: MediaImportItem[];
}

/** A source of assets: pages from a cursor, oldest first so a resumed run doesn't shift. */
export interface MediaImportSourceReader {
  /** Identifies the source in saved progress, without any secret. */
  key: string;
  pages: (cursor: string | null) => AsyncIterable<MediaImportPage>;
}

const fingerprintItems = (items: readonly MediaImportItem[]): string => {
  const hash = createHash("sha256");
  for (const item of items) {
    hash.update(
      JSON.stringify([
        item.publicId,
        item.url,
        item.folder,
        item.name,
        item.tags,
        item.context,
        item.bytes ?? null,
      ]),
    );
    hash.update("\0");
  }
  return hash.digest("hex").slice(0, 16);
};

/** Pages of a list read from files, `batchSize` items each; the cursor is the offset. */
export const listSource = (
  key: string,
  items: MediaImportItem[],
  batchSize: number,
): MediaImportSourceReader => ({
  key: `${key}:${items.length}:${fingerprintItems(items)}`,
  pages: async function* (cursor) {
    for (let start = Number(cursor ?? 0); start < items.length; start += batchSize) {
      yield { cursor: String(start), items: items.slice(start, start + batchSize) };
    }
  },
});

export interface MediaImportScope {
  projectId?: string;
  folderId?: string | null;
  visibility?: MediaVisibility;
}

/** Scopes a media source key by target project, folder and visibility so progress stays isolated. */
export const scopeMediaSource = (
  source: MediaImportSourceReader,
  scope: MediaImportScope,
): MediaImportSourceReader => ({
  key: `${source.key}|project=${scope.projectId ?? ""}|folder=${scope.folderId ?? ""}|visibility=${scope.visibility ?? ""}`,
  pages: source.pages,
});

const cloudinaryItem = (resource: CloudinaryResource): MediaImportItem => {
  const resourceType = resource.resource_type ?? "image";
  const format = resourceType === "raw" ? null : (resource.format ?? null);
  const context: Record<string, string> = {};
  for (const [key, value] of Object.entries(resource.context?.custom ?? {})) {
    context[key] = typeof value === "string" ? value : JSON.stringify(value);
  }
  // Accounts with dynamic folders give `asset_folder`; fixed folders are the public ID's path.
  const folder =
    resource.asset_folder !== undefined
      ? resource.asset_folder || null
      : resource.folder !== undefined
        ? resource.folder || null
        : splitFolder(resource.public_id).folder;
  return {
    url: resource.secure_url,
    publicId: resource.public_id,
    folder,
    name: nameOf(resource.public_id, format),
    tags: resource.tags ?? [],
    context,
    ...(resource.bytes ? { bytes: resource.bytes } : {}),
  };
};

/**
 * Lists an account's uploaded assets through the Admin API (`GET /resources/<type>/upload`), oldest
 * first, `batchSize` (at most 500) a page, with tags and context. The cursor is `<type>:<Cloudinary
 * cursor>`. Credentials go only in the request's Authorization header.
 */
export const cloudinarySource = (options: {
  credentials: CloudinaryCredentials;
  batchSize: number;
  fetch?: typeof fetch;
  apiUrl?: string;
}): MediaImportSourceReader => {
  const fetcher = options.fetch ?? fetch;
  const { cloudName, apiKey, apiSecret } = options.credentials;
  const base = `${(options.apiUrl ?? "https://api.cloudinary.com").replace(/\/+$/, "")}/v1_1/${encodeURIComponent(cloudName)}`;
  const authorization = `Basic ${btoa(`${apiKey}:${apiSecret}`)}`;
  const pageSize = Math.min(Math.max(1, options.batchSize), 500);
  return {
    key: `cloudinary:${cloudName}`,
    pages: async function* (cursor) {
      const [startType, startCursor] = cursor ? splitCursor(cursor) : [undefined, null];
      const types = startType
        ? CLOUDINARY_RESOURCE_TYPES.slice(
            Math.max(0, CLOUDINARY_RESOURCE_TYPES.indexOf(startType as "image")),
          )
        : CLOUDINARY_RESOURCE_TYPES;
      for (const type of types) {
        let next: string | null = type === startType ? startCursor : null;
        do {
          const query = new URLSearchParams({
            max_results: String(pageSize),
            direction: "asc",
            tags: "true",
            context: "true",
          });
          if (next) query.set("next_cursor", next);
          const response = await fetcher(`${base}/resources/${type}/upload?${query}`, {
            headers: { authorization, accept: "application/json" },
          });
          if (!response.ok) {
            const body = (await response.json().catch(() => undefined)) as
              | { error?: { message?: string } }
              | undefined;
            throw new Error(
              `Cloudinary answered ${response.status}${body?.error?.message ? `: ${body.error.message}` : ""}`,
            );
          }
          const page = (await response.json()) as {
            resources?: CloudinaryResource[];
            next_cursor?: string;
          };
          yield {
            cursor: `${type}:${next ?? ""}`,
            items: (page.resources ?? []).map((resource) =>
              cloudinaryItem({ resource_type: type, ...resource }),
            ),
          };
          next = page.next_cursor ?? null;
        } while (next);
      }
    },
  };
};

const splitCursor = (cursor: string): [string, string | null] => {
  const colon = cursor.indexOf(":");
  return colon === -1 ? [cursor, null] : [cursor.slice(0, colon), cursor.slice(colon + 1) || null];
};

// ------ Sending

/** Where items go: the CLI's client in practice. */
export interface MediaImportTarget {
  /** Uploads one item; "skipped" when the project already has its `externalId`. */
  upload: (item: MediaImportItem) => Promise<"imported" | "skipped">;
}

export interface MediaImportFailure {
  publicId: string;
  /** The API's error code, or `failed` for anything else. */
  code: string;
  message: string;
}

/**
 * Codes that no other item would get past: the key or its permissions. The import stops at once,
 * without saving the page it was on as done.
 */
const STOPPING_CODES = new Set([
  "auth/unauthenticated",
  "auth/permission-denied",
  "api-key/missing",
  "api-key/invalid",
  "api-key/project-mismatch",
  "api-key/not-accepted",
]);

/**
 * Progress saved after each batch, so an interrupted import resumes at the batch it was on, with
 * what every run gave so far and the items that failed, which the next run sends again.
 */
interface MediaImportState {
  source: string;
  /** The cursor of the page being imported. */
  cursor: string | null;
  /** Items of that page already sent. */
  done: number;
  /** Every page is in: only `failed` is left to send again. */
  complete?: boolean;
  totals: { imported: number; skipped: number };
  failed: (MediaImportFailure & { item: MediaImportItem })[];
}

export const mediaImportStatePath = (base: string) => `${base}.calmlens-media-import.json`;

/**
 * Imports every page of `source`, sending up to `concurrency` uploads at once and saving progress
 * after each page to `statePath`. A run with the same source first sends again the items earlier
 * runs couldn't import, then resumes at the page it stopped on; the state is removed once every
 * page is in and nothing failed. The totals and failures returned cover every run. An asset the
 * project already has (by `externalId`) is skipped by the API, so resending one is harmless. An
 * invalid key or missing permission stops the import at once (`STOPPING_CODES`).
 */
export const sendMediaImport = async (options: {
  source: MediaImportSourceReader;
  target: MediaImportTarget;
  statePath: string;
  concurrency?: number;
  onBatch?: (progress: { imported: number; skipped: number; failed: number; sent: number }) => void;
}): Promise<{
  imported: number;
  skipped: number;
  failed: MediaImportFailure[];
  resumed: boolean;
}> => {
  const concurrency = Math.max(1, options.concurrency ?? 8);
  let state: MediaImportState = {
    source: options.source.key,
    cursor: null,
    done: 0,
    totals: { imported: 0, skipped: 0 },
    failed: [],
  };
  try {
    const saved = JSON.parse(await readFile(options.statePath, "utf8")) as MediaImportState;
    if (
      saved.source === state.source &&
      Number.isInteger(saved.done) &&
      Array.isArray(saved.failed)
    )
      state = saved;
  } catch {
    // No saved progress: start at the beginning.
  }
  const resumed = state.cursor !== null || state.done > 0 || state.failed.length > 0;
  let sent = 0;
  const save = () => writeFile(options.statePath, `${JSON.stringify(state)}\n`);

  /** Sends `items`, adding their outcomes to the state; throws a stopping error once all settle. */
  const sendAll = async (items: MediaImportItem[]) => {
    const totals = { ...state.totals };
    const failed: MediaImportState["failed"] = [];
    let stopped: unknown;
    let next = 0;
    const worker = async () => {
      while (next < items.length && stopped === undefined) {
        const item = items[next++] as MediaImportItem;
        try {
          const outcome = await options.target.upload(item);
          totals[outcome === "imported" ? "imported" : "skipped"]++;
        } catch (error) {
          const code = error instanceof CalmLensError ? error.code : "failed";
          if (STOPPING_CODES.has(code)) stopped ??= error;
          else
            failed.push({
              publicId: item.publicId,
              code,
              message: error instanceof Error ? error.message : String(error),
              item,
            });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
    if (stopped !== undefined) throw stopped;
    sent += items.length;
    return { totals, failed };
  };

  if (state.failed.length) {
    const retried = await sendAll(state.failed.map(({ item }) => item));
    state = { ...state, totals: retried.totals, failed: retried.failed };
    await save();
    options.onBatch?.({ ...state.totals, failed: state.failed.length, sent });
  }
  let resumeOffset = state.done;
  const pages = state.complete ? [] : options.source.pages(state.cursor);
  for await (const page of pages) {
    const pending = page.items.slice(resumeOffset);
    resumeOffset = 0;
    state = { ...state, cursor: page.cursor, done: page.items.length - pending.length };
    const result = await sendAll(pending);
    state = {
      ...state,
      done: page.items.length,
      totals: result.totals,
      failed: [...state.failed, ...result.failed],
    };
    await save();
    options.onBatch?.({ ...state.totals, failed: state.failed.length, sent });
  }
  if (state.failed.length) {
    state = { ...state, complete: true };
    await save();
  } else await rm(options.statePath, { force: true });
  return {
    ...state.totals,
    failed: state.failed.map(({ item: _item, ...failure }) => failure),
    resumed,
  };
};

// ------ The CalmLens side

const isImagePath = (item: MediaImportItem) =>
  /\.(jpe?g|png|webp|gif|avif|heic|heif|bmp|tiff?|svg)$/i.test(item.name);

const normalizeFolderPath = (path: string) =>
  path
    .split("/")
    .map((segment) => segment.trim())
    .filter(Boolean)
    .join("/");

const ancestorPaths = (clean: string): string[] => {
  if (!clean) return [];
  const segments = clean.split("/");
  const paths: string[] = [];
  for (let i = 1; i <= segments.length; i++) {
    paths.push(segments.slice(0, i).join("/"));
  }
  return paths;
};

/** Counts the distinct folder paths that importing `items` uses or creates. */
export const countMediaFolders = (items: readonly Pick<MediaImportItem, "folder">[]): number => {
  const paths = new Set<string>();
  for (const item of items) {
    if (!item.folder) continue;
    for (const path of ancestorPaths(normalizeFolderPath(item.folder))) {
      paths.add(path);
    }
  }
  return paths.size;
};

/**
 * Uploads through a server client: by URL, which CalmLens fetches itself, or for originals over
 * the remote URL limit, downloaded here and sent in parts. Folder paths are created as needed under
 * `rootFolderId` and cached for the run. Newly created folders that end up empty after failed
 * uploads are cleaned up so interrupted or failed imports leave no orphan folders behind.
 */
export const clientTarget = (
  client: CalmLensServerClient,
  options: {
    rootFolderId?: string | null;
    visibility?: MediaVisibility;
    fetch?: typeof fetch;
  } = {},
): MediaImportTarget => {
  const fetcher = options.fetch ?? fetch;
  const folders = new Map<string, Promise<string | null>>();
  folders.set("", Promise.resolve(options.rootFolderId ?? null));
  const createdFolders = new Map<string, string>();
  const succeededPaths = new Set<string>();
  const activeCounts = new Map<string, number>();
  const pendingCleanup = new Map<string, Promise<void>>();

  const findChild = async (parentId: string | null, name: string) => {
    for await (const folder of client.folders.list({
      ...(parentId ? { parentId } : {}),
      search: name.slice(0, 100),
    })) {
      if (folder.name === name) return folder.id;
    }
    return undefined;
  };

  const folderId = (path: string): Promise<string | null> => {
    const clean = normalizeFolderPath(path);
    const known = folders.get(clean);
    if (known) return known;
    const slash = clean.lastIndexOf("/");
    const name = clean.slice(slash + 1).slice(0, 100);
    const created = (async () => {
      const cleanup = pendingCleanup.get(clean);
      if (cleanup) await cleanup;
      const parentId = await folderId(slash === -1 ? "" : clean.slice(0, slash));
      const existing = await findChild(parentId, name);
      if (existing) return existing;
      try {
        const folder = await client.folders.create({ name, parentId });
        createdFolders.set(clean, folder.id);
        return folder.id;
      } catch (error) {
        // Another upload created it first.
        if (error instanceof CalmLensError && error.code === "folder/duplicate-name") {
          const found = await findChild(parentId, name);
          if (found) return found;
        }
        throw error;
      }
    })();
    folders.set(clean, created);
    created.catch(() => folders.delete(clean));
    return created;
  };

  const hasChild = (parentPath: string) => {
    const prefix = `${parentPath}/`;
    for (const candidate of createdFolders.keys()) {
      if (candidate.startsWith(prefix)) return true;
    }
    for (const [candidate, count] of activeCounts) {
      if (count > 0 && candidate.startsWith(prefix)) return true;
    }
    return false;
  };

  const cleanupUnusedFolders = async (paths: string[]) => {
    for (const path of paths) {
      const next = (activeCounts.get(path) ?? 1) - 1;
      if (next <= 0) activeCounts.delete(path);
      else activeCounts.set(path, next);
    }
    for (let i = paths.length - 1; i >= 0; i--) {
      const path = paths[i]!;
      if (
        !createdFolders.has(path) ||
        succeededPaths.has(path) ||
        activeCounts.has(path) ||
        hasChild(path)
      ) {
        continue;
      }
      const id = createdFolders.get(path)!;
      createdFolders.delete(path);
      folders.delete(path);
      const del = client.folders.delete({ folderId: id }).then(
        () => true,
        () => false,
      );
      const settled = del.then(() => undefined);
      pendingCleanup.set(path, settled);
      const deleted = await del;
      if (pendingCleanup.get(path) === settled) pendingCleanup.delete(path);
      if (!deleted) break;
    }
  };

  return {
    upload: async (item) => {
      const folderPath = item.folder ? normalizeFolderPath(item.folder) : "";
      const paths = ancestorPaths(folderPath);
      for (const path of paths) {
        activeCounts.set(path, (activeCounts.get(path) ?? 0) + 1);
      }
      try {
        const fields = {
          name: item.name,
          externalId: item.publicId,
          folderId: folderPath ? await folderId(folderPath) : (options.rootFolderId ?? null),
          ...(options.visibility ? { visibility: options.visibility } : {}),
          ...(item.tags.length ? { tags: item.tags } : {}),
          ...(Object.keys(item.context).length
            ? {
                metadata: { ...item.context },
              }
            : {}),
        };
        const limit = isImagePath(item)
          ? REMOTE_URL_LIMIT_BYTES.image
          : REMOTE_URL_LIMIT_BYTES.other;
        const sendDownloaded = async () => {
          // A seekable file keeps multipart retries available without retaining
          // a whole remote original in memory.
          const directory = await mkdtemp(join(tmpdir(), "calmlens-import-"));
          const path = join(directory, "original");
          const abort = new AbortController();
          try {
            const response = await fetcher(item.url, {
              signal: AbortSignal.any([abort.signal, AbortSignal.timeout(30 * 60 * 1000)]),
            });
            if (!response.ok || !response.body)
              throw new Error(`${item.url} answered ${response.status}`);
            const type =
              response.headers.get("content-type")?.split(";")[0]?.trim() ||
              "application/octet-stream";
            const max = type.startsWith("image/") ? 20 * 1024 * 1024 : 2 * 1024 ** 3;
            let size = 0;
            async function* bounded(source: ReadableStream<Uint8Array>) {
              for await (const chunk of source) {
                size += chunk.byteLength;
                if (size > max) throw new Error("Original exceeds the upload limit");
                yield chunk;
              }
            }
            await pipeline(
              bounded(response.body),
              createWriteStream(path, { mode: 0o600, flags: "wx" }),
            );
            await client.assets.create({ ...fields, content: await openAsBlob(path, { type }) });
          } finally {
            abort.abort();
            await rm(directory, { recursive: true, force: true });
          }
        };
        try {
          if (item.bytes !== undefined && item.bytes > limit) {
            await sendDownloaded();
          } else {
            try {
              await client.assets.create({ ...fields, url: item.url });
            } catch (error) {
              // An original of unknown size over the remote URL limit: send it in parts instead.
              if (
                item.bytes === undefined &&
                error instanceof CalmLensError &&
                error.code === "upload/too-large"
              ) {
                await sendDownloaded();
              } else {
                throw error;
              }
            }
          }
          for (const path of paths) succeededPaths.add(path);
          return "imported";
        } catch (error) {
          if (error instanceof CalmLensError && error.code === "asset/duplicate-external-id") {
            return "skipped";
          }
          throw error;
        }
      } finally {
        await cleanupUnusedFolders(paths);
      }
    },
  };
};
