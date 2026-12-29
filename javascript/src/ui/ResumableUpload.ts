// Cross-reload resumable upload session persistence (localStorage by default, or any custom
// Storage-compatible store). Zero external imports so both `CalmLensAppClient` and
// `UploadController` can share it without circular dependencies.

/** Storage interface matching `window.localStorage` / `window.sessionStorage`. */
export interface ResumableUploadStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Configuration for cross-reload resumable multipart uploads. */
export type ResumableUploadOptions =
  | boolean
  | {
      /** Custom storage backend; defaults to `globalThis.localStorage` in browsers. */
      storage?: ResumableUploadStorage;
      /** Prefix for storage keys. Defaults to `"calmlens:upload:"`. */
      keyPrefix?: string;
      /** How long saved sessions remain eligible for resume (ms). Defaults to 24 hours. */
      ttlMs?: number;
    };

/** Saved state for an in-progress multipart upload. */
export interface ResumableUploadRecord {
  readonly assetId: string;
  readonly idempotencyKey: string;
  readonly token?: string;
  readonly partSizeBytes: number;
  readonly totalSize: number;
  /** Epoch milliseconds when this record expires. */
  readonly expiresAt: number;
}

/** Minimal file fields needed to build a stable upload fingerprint. */
export interface FingerprintableFile {
  readonly name: string;
  readonly type: string;
  readonly size: number;
  readonly lastModified?: number;
}

const DEFAULT_KEY_PREFIX = "calmlens:upload:";
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;

/** Computes a stable key identifying the uploader and file version across page reloads. */
export const uploadFingerprint = (uploaderId: string, file: FingerprintableFile): string => {
  const modified = typeof file.lastModified === "number" ? file.lastModified : 0;
  return `${uploaderId}|${file.size}|${modified}|${file.type}|${file.name}`;
};

const storageKey = (prefix: string, fingerprint: string): string => `${prefix}${fingerprint}`;

const keyPrefixOf = (option: ResumableUploadOptions | undefined): string =>
  typeof option === "object" && option.keyPrefix ? option.keyPrefix : DEFAULT_KEY_PREFIX;

const ttlOf = (option: ResumableUploadOptions | undefined): number =>
  typeof option === "object" && typeof option.ttlMs === "number" && option.ttlMs > 0
    ? option.ttlMs
    : DEFAULT_TTL_MS;

/** Resolves the storage backend for `option`, returning `undefined` when disabled or unavailable. */
export const resolveResumableStorage = (
  option: ResumableUploadOptions | undefined,
): ResumableUploadStorage | undefined => {
  if (option === false) return undefined;
  if (typeof option === "object" && option.storage) return option.storage;
  try {
    const ls = (globalThis as { localStorage?: ResumableUploadStorage }).localStorage;
    if (
      ls &&
      typeof ls.getItem === "function" &&
      typeof ls.setItem === "function" &&
      typeof ls.removeItem === "function"
    ) {
      return ls;
    }
  } catch {
    // Sandboxed iframes or restricted browsers can throw SecurityError on property access.
  }
  return undefined;
};

/** Reads and validates a saved resumable record, auto-pruning expired or corrupt entries. */
export const loadResumableRecord = (
  option: ResumableUploadOptions | undefined,
  fingerprint: string,
  now = Date.now(),
): ResumableUploadRecord | undefined => {
  const storage = resolveResumableStorage(option);
  if (!storage) return undefined;
  const key = storageKey(keyPrefixOf(option), fingerprint);
  let raw: string | null;
  try {
    raw = storage.getItem(key);
  } catch {
    return undefined;
  }
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as Partial<ResumableUploadRecord>;
    if (
      !parsed ||
      typeof parsed.assetId !== "string" ||
      typeof parsed.idempotencyKey !== "string" ||
      typeof parsed.partSizeBytes !== "number" ||
      typeof parsed.totalSize !== "number" ||
      typeof parsed.expiresAt !== "number" ||
      parsed.expiresAt <= now
    ) {
      try {
        storage.removeItem(key);
      } catch {}
      return undefined;
    }
    return {
      assetId: parsed.assetId,
      idempotencyKey: parsed.idempotencyKey,
      ...(typeof parsed.token === "string" ? { token: parsed.token } : {}),
      partSizeBytes: parsed.partSizeBytes,
      totalSize: parsed.totalSize,
      expiresAt: parsed.expiresAt,
    };
  } catch {
    try {
      storage.removeItem(key);
    } catch {}
    return undefined;
  }
};

/** Persists a resumable upload record; ignores quota and privacy errors. */
export const saveResumableRecord = (
  option: ResumableUploadOptions | undefined,
  fingerprint: string,
  record: Omit<ResumableUploadRecord, "expiresAt"> & { expiresAt?: number },
  now = Date.now(),
): void => {
  const storage = resolveResumableStorage(option);
  if (!storage) return;
  const ttl = ttlOf(option);
  const expiresAt =
    typeof record.expiresAt === "number" && record.expiresAt > now
      ? Math.min(record.expiresAt, now + ttl)
      : now + ttl;
  const stored: ResumableUploadRecord = {
    assetId: record.assetId,
    idempotencyKey: record.idempotencyKey,
    ...(record.token ? { token: record.token } : {}),
    partSizeBytes: record.partSizeBytes,
    totalSize: record.totalSize,
    expiresAt,
  };
  try {
    storage.setItem(storageKey(keyPrefixOf(option), fingerprint), JSON.stringify(stored));
  } catch {
    // QuotaExceededError or blocked storage shouldn't break uploads.
  }
};

/** Removes a saved resumable upload record; ignores storage errors. */
export const clearResumableRecord = (
  option: ResumableUploadOptions | undefined,
  fingerprint: string,
): void => {
  const storage = resolveResumableStorage(option);
  if (!storage) return;
  try {
    storage.removeItem(storageKey(keyPrefixOf(option), fingerprint));
  } catch {}
};
