import { DOMAIN, normalizeUploadMimeType } from "../contract/SharedConstants.js";
import { CalmLensError, invalidArgument, invalidConfig, SDK_ERROR_CODES } from "./CalmLensError";
import { TRANSFORM_OPTIONS_SCHEMA } from "./CalmLensTransformSchema";
import type {
  Asset,
  CalmLensAppClientOptions,
  CalmLensServerClientOptions,
  CdnTransform,
  ClassifyTextOptions,
  ConnectionOptions,
  ImageTransformOptions,
  SubmitAssetOptions,
  UploadedAsset,
  WaitForAssetDecisionOptions,
} from "./CalmLensTypes";
import {
  UPLOAD_MIME_PREFIXES,
  UPLOAD_MIME_REJECTED,
  UPLOAD_MIME_SUFFIXES,
  UPLOAD_MIME_TYPES,
} from "./CalmLensUploadMimeTypes";

const assertHttpUrl = (name: string, value: string | undefined) => {
  if (value === undefined) return;
  let url: URL | undefined;
  try {
    url = new URL(value);
  } catch {}
  if (!url || (url.protocol !== "https:" && url.protocol !== "http:")) {
    throw invalidConfig(`${name} must be an absolute http(s) URL`);
  }
};

const assertInteger = (name: string, value: number | undefined, minimum: number) => {
  if (value !== undefined && (!Number.isSafeInteger(value) || value < minimum)) {
    throw invalidConfig(
      minimum === 0
        ? `${name} must be a non-negative integer`
        : `${name} must be a positive integer`,
    );
  }
};

const configPathSegment = (value: unknown, name: string) => {
  try {
    encodePathSegment(value as string, name);
  } catch (error) {
    throw invalidConfig((error as CalmLensError).message.replace(/^\[calmlens\] /, ""));
  }
};

/** Checks the options both clients share: where requests go and how they're sent. */
const validateConnectionOptions = (options: ConnectionOptions) => {
  if ("requestBackend" in options) {
    throw invalidConfig(
      "requestBackend is no longer supported; pass a fetch implementation as fetch",
    );
  }
  validateRequestOptions(options);
  assertInteger("maxResponseBytes", options.maxResponseBytes, 1);
  const { partSizeBytes } = options;
  if (
    partSizeBytes !== undefined &&
    (!Number.isSafeInteger(partSizeBytes) ||
      partSizeBytes < 5 * 1024 * 1024 ||
      partSizeBytes > 64 * 1024 * 1024)
  ) {
    throw invalidConfig(
      "partSizeBytes must be an integer from 5 MiB (5242880) to 64 MiB (67108864)",
    );
  }
  for (const name of ["fetch", "uploadFetch"] as const) {
    if (options[name] !== undefined && typeof options[name] !== "function") {
      throw invalidConfig(`${name} must be a function`);
    }
  }
  assertHttpUrl("baseUrl", options.baseUrl);
  const { appInfo, onAttempt, logger } = options;
  if (
    appInfo !== undefined &&
    (!appInfo ||
      typeof appInfo.name !== "string" ||
      !/^[^\s/()]+$/.test(appInfo.name) ||
      !/^[\x21-\x7e]+$/.test(appInfo.name) ||
      (appInfo.version !== undefined && !/^[\x21-\x27\x2a-\x7e]+$/.test(String(appInfo.version))) ||
      (appInfo.url !== undefined && !/^[\x20-\x27\x2a-\x7e]*$/.test(String(appInfo.url))))
  ) {
    throw invalidConfig(
      "appInfo needs a name without spaces, slashes or parentheses, a version without spaces or parentheses, and a url without parentheses, in printable ASCII",
    );
  }
  if (onAttempt !== undefined && typeof onAttempt !== "function") {
    throw invalidConfig("onAttempt must be a function");
  }
  if (
    logger !== undefined &&
    (!logger || typeof logger.debug !== "function" || typeof logger.info !== "function")
  ) {
    throw invalidConfig("logger must have debug and info methods, as console does");
  }
};

/**
 * Checks server client options before the client sets anything up. `CalmLensServerClient` and
 * `MockCalmLensServerClient` share it so both reject the same configuration.
 */
export const validateServerClientOptions = (options: CalmLensServerClientOptions) => {
  if (!options || typeof options !== "object") throw invalidConfig("Client options are required");
  if (!options.apiKey || typeof options.apiKey !== "string") {
    throw invalidConfig("API key is required");
  }
  // Only what can be sent as a header is checked: the API decides whether a key is real.
  if (!/^[\x21-\x7e]+$/.test(options.apiKey)) {
    throw invalidConfig("API key must be printable ASCII without spaces");
  }
  if (!options.projectId) throw invalidConfig("Project ID is required");
  configPathSegment(options.projectId, "Project ID");
  validateConnectionOptions(options);
  if (options.cdnFetch !== undefined && typeof options.cdnFetch !== "function") {
    throw invalidConfig("cdnFetch must be a function");
  }
  assertHttpUrl("cdnBaseUrl", options.cdnBaseUrl);
};

/** Checks app client options before the client sets anything up. */
export const validateAppClientOptions = (options: CalmLensAppClientOptions) => {
  if (!options || typeof options !== "object") throw invalidConfig("Client options are required");
  if ("apiKey" in options && options.apiKey !== undefined) {
    throw invalidConfig(
      "CalmLensAppClient never takes an API key, which anyone using the browser or app could read. Upload through uploaderId, and keep the API key in CalmLensServerClient on your server.",
    );
  }
  if (!options.uploaderId) throw invalidConfig("Uploader ID is required");
  configPathSegment(options.uploaderId, "Uploader ID");
  if (options.projectId !== undefined) configPathSegment(options.projectId, "Project ID");
  assertHttpUrl("cdnBaseUrl", options.cdnBaseUrl);
  if (options.getToken !== undefined && typeof options.getToken !== "function") {
    throw invalidConfig("getToken must be a function that returns a token");
  }
  if (
    options.token !== undefined &&
    typeof options.token !== "string" &&
    typeof options.token !== "function"
  ) {
    throw invalidConfig("token must be a string or a function that returns one");
  }
  if (options.humanCheck !== undefined && typeof options.humanCheck !== "function") {
    throw invalidConfig("humanCheck must be a function that returns a token");
  }
  validateConnectionOptions(options);
};

/** Checks a client's request defaults. */
export const validateRequestOptions = (options: {
  timeoutMs?: number;
  uploadTimeoutMs?: number;
  maxRetries?: number;
}) => {
  assertInteger("timeoutMs", options.timeoutMs, 1);
  assertInteger("uploadTimeoutMs", options.uploadTimeoutMs, 1);
  assertInteger("maxRetries", options.maxRetries, 0);
};

/** The options that name an asset's CDN URL and a resource beneath it. */
const CDN_LOCATION_KEYS = [
  "assetId",
  "externalId",
  "lens",
  "projectId",
  "resource",
  "transform",
  "viewerClaims",
];

/**
 * Option keys of methods that send no request of their own, or that take keys of their own beside
 * a request's; CalmLensOptionKeys, generated from the API, has the rest.
 */
const LOCAL_OPTION_KEYS: Readonly<Record<string, readonly string[]>> = {
  "assets.waitForDelivery": ["assetId", "signal", "timeoutMs", "resource"],
  "assets.waitForDecision": ["assetId", "signal", "timeoutMs"],
  "cdn.getAssetUrl": CDN_LOCATION_KEYS,
  "cdn.signTransformUrl": CDN_LOCATION_KEYS,
  "cdn.serve": [...CDN_LOCATION_KEYS, "init"],
  "clientTokens.sign": [
    "author",
    "delete",
    "expiresIn",
    "projectId",
    "read",
    "skipHumanCheck",
    "thread",
    "update",
    "upload",
  ],
};
/** Options of uploads started with `part` that the SDK sends in the query. */
const MULTIPART_START_KEYS = ["parallelParts", "totalSha256"];
/** Uploads also take an `idempotencyKey`, which the SDK sends as a header. */
const IDEMPOTENT_OPERATIONS = [
  "assets.create",
  "assets.classify",
  "assets.uploadPart",
  "text.classify",
];

/**
 * Throws `sdk/invalid-argument` for an option `operation` doesn't take, such as a misspelt key,
 * instead of silently dropping it. `apiKeys` is the client's generated table of the keys each
 * method sends to the API. Anything other than an object is left to the method's own checks.
 */
export const checkOptionKeys = (
  options: unknown,
  operation: string,
  apiKeys: Readonly<Record<string, readonly string[]>>,
) => {
  if (!options || typeof options !== "object" || Array.isArray(options)) return;
  const allowed = LOCAL_OPTION_KEYS[operation] ?? apiKeys[operation];
  if (!allowed) throw new Error(`No option keys for ${operation}`);
  const unknown = Object.keys(options).filter(
    (key) =>
      !allowed.includes(key) &&
      !(MULTIPART_START_KEYS.includes(key) && allowed.includes("totalSizeInBytes")) &&
      !(key === "idempotencyKey" && IDEMPOTENT_OPERATIONS.includes(operation)),
  );
  if (unknown.length) {
    throw invalidArgument(
      `Unknown option${unknown.length > 1 ? "s" : ""} for ${operation}: ${unknown.join(", ")}`,
      { operation, options: unknown },
    );
  }
};

export const toTextAssetOptions = ({
  text,
  name,
  ...options
}: ClassifyTextOptions): SubmitAssetOptions => {
  if (typeof text !== "string") throw invalidArgument("text must be a string");
  // Without a name, the asset is named after its external ID, else `text`.
  const { externalId } = options as { externalId?: unknown };
  const defaultName = typeof externalId === "string" && externalId ? externalId : "text";
  return {
    ...options,
    name: name ?? defaultName,
    content: { plainText: text, type: "text/plain" },
  };
};

/**
 * A random UUID v4. React Native has no `crypto` global, so this falls back to
 * `crypto.getRandomValues` and then to `Math.random`; the SDK only uses it for idempotency keys,
 * which need to be unique rather than secret.
 */
export const randomUuid = (): string => {
  const crypto = (globalThis as { crypto?: Partial<Crypto> }).crypto;
  if (typeof crypto?.randomUUID === "function") return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (typeof crypto?.getRandomValues === "function") crypto.getRandomValues(bytes);
  else for (let index = 0; index < bytes.length; index++) bytes[index] = Math.random() * 256;
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

/**
 * Encodes an identifier as one URL path segment. `.` and `..` are rejected because URL
 * resolution would treat them as relative segments and send the request to another route.
 */
export const encodePathSegment = (value: unknown, name: string): string => {
  if (typeof value !== "string" || !value) throw invalidArgument(`${name} is required`);
  if (value === "." || value === "..") throw invalidArgument(`${name} cannot be "." or ".."`);
  return encodeURIComponent(value);
};

/**
 * Whether the API accepts an upload of this MIME type: an image, audio, video, text, document or
 * website type, not a container such as `application/octet-stream`. It refuses any other type with
 * `upload/unsupported-type`.
 */
export const isAcceptedUploadMimeType = (mimeType: string): boolean => {
  const type = normalizeUploadMimeType(mimeType);
  if (UPLOAD_MIME_REJECTED.includes(type)) return false;
  return (
    UPLOAD_MIME_PREFIXES.some((prefix) => type.startsWith(prefix)) ||
    UPLOAD_MIME_SUFFIXES.some((suffix) => type.endsWith(suffix)) ||
    UPLOAD_MIME_TYPES.includes(type)
  );
};

const TRANSFORM_OPTION_NAME = /^[a-z][a-zA-Z0-9]*$/;
// <generated: image-transform-colours>
// Generated by packages/sdk-contract/generate.ts from IMAGE_TRANSFORM_OPTIONS_SCHEMA; do not edit.
// Options that hold colours, written as hex without `#` in a selector.
const TRANSFORM_COLOUR_KEYS = new Set([
  "background",
  "border.color",
  "tint",
  "duotone.dark",
  "duotone.light",
  "colorize.color",
  "outline.color",
  "replaceColor.from",
  "replaceColor.to",
  "makeTransparent.color",
  "shadow.color",
  "trim.border.color",
  "overlays.*.color",
  "overlays.*.strokeColor",
  "overlays.*.background",
]);
// </generated: image-transform-colours>
const HEX_COLOUR = /^#((?:[0-9a-f]{3}){1,2}|(?:[0-9a-f]{4}){1,2})$/i;
/** A list item's index in a selector key (`overlays.0.asset`): no leading zeros. */
const TRANSFORM_INDEX_PART = /^(?:0|[1-9]\d{0,2})$/;

/** Options that are text even when it reads as a number, such as `aspectRatio=1.5`. */
const TRANSFORM_TEXT_KEYS = new Set(["overlays.*.text", "pages", "aspectRatio"]);
/** The key as TRANSFORM_COLOUR_KEYS writes it: a list item's index as `*`. */
const transformColourKey = (key: string): string =>
  key
    .split(".")
    .map((part) => (TRANSFORM_INDEX_PART.test(part) ? "*" : part))
    .join(".");

/** Percent-encodes everything except RFC 3986 unreserved characters (`A-Z a-z 0-9 - . _ ~`). */
const encodeTransformComponent = (value: string): string =>
  encodeURIComponent(value).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const appendTransformOptions = (pairs: string[], key: string, value: unknown): void => {
  if (value === undefined || value === null) return;
  if (Array.isArray(value)) {
    // A list's items keep their order, each under its index.
    value.forEach((item, index) => {
      if (!isPlainObject(item)) {
        throw invalidArgument(`Item ${index} of transform option "${key}" must be an object`);
      }
      const count = pairs.length;
      appendTransformOptions(pairs, `${key}.${index}`, item);
      if (pairs.length === count) {
        throw invalidArgument(`Item ${index} of transform option "${key}" has no options`);
      }
    });
    return;
  }
  if (isPlainObject(value)) {
    for (const child of Object.keys(value).sort()) {
      if (!TRANSFORM_OPTION_NAME.test(child)) {
        throw invalidArgument(`Transform option "${key}.${child}" is not a valid name`);
      }
      appendTransformOptions(pairs, `${key}.${child}`, value[child]);
    }
    return;
  }
  let text: string;
  if (typeof value === "string") {
    const hex = TRANSFORM_COLOUR_KEYS.has(transformColourKey(key)) ? HEX_COLOUR.exec(value) : null;
    text = hex ? hex[1].toLowerCase() : value;
  } else if (typeof value === "boolean") text = String(value);
  else if (typeof value === "number" && Number.isFinite(value)) text = String(value);
  else
    throw invalidArgument(
      `Transform option "${key}" must be a string, number, boolean, object or list`,
    );
  pairs.push(`${key}=${encodeTransformComponent(text)}`);
};

interface TransformRule {
  type?: string;
  enum?: readonly unknown[];
  minimum?: number;
  maximum?: number;
  oneOf?: readonly TransformRule[];
  properties?: Readonly<Record<string, TransformRule>>;
  required?: readonly string[];
  items?: TransformRule;
  maxItems?: number;
}

const hasRuleType = (type: string | undefined, value: unknown): boolean => {
  switch (type) {
    case "object":
      return isPlainObject(value);
    case "array":
      return Array.isArray(value);
    case "string":
    case "boolean":
      return typeof value === type;
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "integer":
      return typeof value === "number" && Number.isInteger(value);
    default:
      return true;
  }
};

/**
 * Checks transform options against the image transform schema, as the CDN does, and returns the
 * dotted keys it doesn't know and those whose values it refuses (or that are required and missing).
 * `null` options are left out of a selector, so they are not checked. Used by the mock CDN: the
 * real client leaves transform options to the CDN.
 */
export const checkTransformOptions = (
  options: Record<string, unknown>,
): { unknownKeys: string[]; invalidKeys: string[] } => {
  const unknownKeys: string[] = [];
  const invalidKeys: string[] = [];
  const check = (schema: TransformRule, value: unknown, key: string): void => {
    const rule = schema.oneOf ? schema.oneOf.find(({ type }) => hasRuleType(type, value)) : schema;
    if (
      !rule ||
      !hasRuleType(rule.type, value) ||
      (rule.enum && !rule.enum.includes(value)) ||
      (rule.minimum !== undefined && (value as number) < rule.minimum) ||
      (rule.maximum !== undefined && (value as number) > rule.maximum) ||
      (rule.maxItems !== undefined && (value as unknown[]).length > rule.maxItems)
    ) {
      invalidKeys.push(key);
      return;
    }
    if (rule.type === "array") {
      (value as unknown[]).forEach((item, index) => {
        check(rule.items!, item, `${key}.${index}`);
      });
      return;
    }
    if (rule.type !== "object") return;
    const object = value as Record<string, unknown>;
    const path = (name: string) => (key ? `${key}.${name}` : name);
    for (const name of rule.required ?? []) {
      if (object[name] === undefined || object[name] === null) invalidKeys.push(path(name));
    }
    for (const name of Object.keys(object).sort()) {
      if (object[name] === undefined || object[name] === null) continue;
      const child = rule.properties?.[name];
      if (child) check(child, object[name], path(name));
      else unknownKeys.push(path(name));
    }
  };
  check(TRANSFORM_OPTIONS_SCHEMA as TransformRule, options, "");
  for (const key of undrawableTransformKeys(options))
    if (!invalidKeys.includes(key)) invalidKeys.push(key);
  return { unknownKeys, invalidKeys };
};

/** A colour the CDN draws: hex of 3, 4, 6 or 8 digits with an optional `#`, or `transparent`. */
const DRAWABLE_COLOUR = /^(?:transparent|#?(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8}))$/i;
const codePointRange = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => String.fromCodePoint(from + index));
/** The characters every overlay font draws (packages/shared/src/OverlayText.ts). */
const LATIN_EXT_A_CHARACTERS = "ĀāĂăĄąĆćČčĎďĒēĘęĚěĞğĪīİıŁłŃńŇňŌōŐőŒœŘřŚśŞşŠšŤťŪūŮůŰűŹźŻżŽž";
const OVERLAY_CHARACTERS: ReadonlySet<string> = new Set([
  "\n",
  ...codePointRange(0x20, 0x7e),
  ...codePointRange(0xa0, 0xff).filter((character) => character !== "\u00ad"),
  ...LATIN_EXT_A_CHARACTERS,
  ..."‘’‚“”„–—…•€™‹›",
]);

/**
 * The dotted keys of options the CDN can't draw, as its own checks find them
 * (`validateTransformOptions`), for the mock's CDN and lens saves: a colour option that isn't a hex colour or `transparent`, and
 * overlay text with a character the overlay fonts lack. The schema alone accepts both.
 */
export const undrawableTransformKeys = (options: Record<string, unknown>): string[] => {
  const keys: string[] = [];
  const visit = (value: unknown, key: string) => {
    if (Array.isArray(value))
      value.forEach((item, index) => {
        visit(item, `${key}.${index}`);
      });
    else if (value !== null && typeof value === "object")
      for (const [name, child] of Object.entries(value))
        visit(child, key ? `${key}.${name}` : name);
    else if (typeof value !== "string") return;
    else if (TRANSFORM_COLOUR_KEYS.has(transformColourKey(key))) {
      if (!DRAWABLE_COLOUR.test(value)) keys.push(key);
    } else if (/^overlays\.\d+\.text$/.test(key)) {
      if ([...value].some((character) => !OVERLAY_CHARACTERS.has(character))) keys.push(key);
    }
  };
  visit(options, "");
  return keys;
};

/**
 * Reads a CDN selector, the path segment after `/rendered` as sent (still percent-encoded), as the
 * CDN does (packages/shared/src/TransformSelector.ts): an optional first `@lens`, then `key=value`
 * options with dotted keys for nested ones and a list item's index (`overlays.0.asset`, numbered
 * from 0 with none missing) for an item of a list (a bare key is `true`). Values are numbers, `true`,
 * `false`, hex colours (`#` added) for colour options, or text. Throws on anything the CDN refuses
 * as `transform/invalid`. Used by the mock CDN.
 */
export const parseTransformSelector = (
  selector: string,
): { lens?: string; options?: Record<string, unknown> } => {
  if (!selector) return {};
  const fail = () => new Error(`Invalid transform selector "${selector}"`);
  if (selector.includes("/")) throw fail();
  const decode = (text: string) => {
    try {
      return decodeURIComponent(text);
    } catch {
      throw fail();
    }
  };
  const entries = selector.split(",");
  let lens: string | undefined;
  if (entries[0]!.startsWith("@")) {
    lens = decode(entries.shift()!.slice(1));
    if (!/^[a-z0-9-]{1,50}$/.test(lens)) throw fail();
  }
  if (!entries.length) return { lens };
  const options: Record<string, unknown> = {};
  for (const entry of entries) {
    if (!entry || entry.startsWith("@")) throw fail();
    const separator = entry.indexOf("=");
    const key = separator === -1 ? entry : entry.slice(0, separator);
    const parts = key.split(".");
    if (
      !TRANSFORM_OPTION_NAME.test(parts[0]!) ||
      !parts.every((part) => TRANSFORM_OPTION_NAME.test(part) || TRANSFORM_INDEX_PART.test(part))
    ) {
      throw fail();
    }
    let value: unknown = true;
    if (separator !== -1) {
      const text = decode(entry.slice(separator + 1));
      if (text === "") throw fail();
      value = TRANSFORM_TEXT_KEYS.has(transformColourKey(key))
        ? text
        : TRANSFORM_COLOUR_KEYS.has(transformColourKey(key)) && HEX_COLOUR.test(`#${text}`)
          ? `#${text.toLowerCase()}`
          : /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(text)
            ? Number(text)
            : text === "true" || text === "false"
              ? text === "true"
              : text;
    }
    let target = options;
    for (const part of parts.slice(0, -1)) {
      const next = target[part];
      if (next !== undefined && !isPlainObject(next)) throw fail();
      target = (target[part] ??= {}) as Record<string, unknown>;
    }
    const last = parts.at(-1)!;
    if (last in target) throw fail();
    target[last] = value;
  }
  // Objects keyed by indexes become lists: indexes only, numbered from 0, each item an object.
  const withLists = (object: Record<string, unknown>): void => {
    for (const [name, value] of Object.entries(object)) {
      if (!isPlainObject(value)) continue;
      withLists(value);
      const names = Object.keys(value);
      if (!names.some((child) => TRANSFORM_INDEX_PART.test(child))) continue;
      if (!names.every((child) => TRANSFORM_INDEX_PART.test(child))) throw fail();
      const indexes = names.map(Number).sort((a, b) => a - b);
      if (indexes.some((index, position) => index !== position)) throw fail();
      object[name] = indexes.map((index) => {
        const item = value[String(index)];
        if (!isPlainObject(item)) throw fail();
        return item;
      });
    }
  };
  withLists(options);
  return { lens, options };
};

/**
 * Serializes structured transform options as a CDN selector, such as `fit=cover,width=640`. Option
 * keys are sorted so equal transforms share a URL, nested keys are dotted (`border.color`), a
 * list's items are written in order under their index (`overlays.0.asset`), colours are hex
 * without `#`, and values are percent-encoded.
 */
export const serializeTransform = (transform: ImageTransformOptions): string => {
  if (!isPlainObject(transform)) throw invalidArgument("Transform options must be an object");
  const pairs: string[] = [];
  for (const key of Object.keys(transform).sort()) {
    if (!TRANSFORM_OPTION_NAME.test(key)) {
      throw invalidArgument(`Transform option "${key}" is not a valid name`);
    }
    appendTransformOptions(pairs, key, (transform as Record<string, unknown>)[key]);
  }
  if (pairs.length === 0) throw invalidArgument("A transform needs at least one option");
  return pairs.join(",");
};

/** Returns the selector string the API and CDN accept for a string or structured transform. */
export const transformSelector = (transform: CdnTransform | undefined): string | undefined => {
  if (transform === undefined || typeof transform !== "string") {
    return transform === undefined ? undefined : serializeTransform(transform);
  }
  // A transform is one path segment of options: it must not add a segment, lens, query or fragment.
  if (/[/?#]/.test(transform) || transform.includes("..") || transform.startsWith("@")) {
    throw invalidArgument('Transform cannot contain "/", "..", "?" or "#", or start with "@"');
  }
  return transform;
};

export const DEFAULT_CDN_BASE_URL = `https://cdn.${DOMAIN}/v1`;

/**
 * Serialises a query object the way the API reads it: plain values as text, lists of IDs and enum
 * values comma-separated, and structured values as JSON. Every key and value is percent-encoded
 * and missing values are omitted.
 */
export const stringifyQuery = (query: Record<string, unknown>): string =>
  Object.entries(query)
    .flatMap(([key, value]) => {
      if (value === undefined || value === null) return [];
      const text = Array.isArray(value)
        ? value.every((item) => typeof item === "string" || typeof item === "number")
          ? value.join(",")
          : JSON.stringify(value)
        : typeof value === "object"
          ? JSON.stringify(value)
          : String(value);
      return [`${encodeURIComponent(key)}=${encodeURIComponent(text)}`];
    })
    .join("&");

/**
 * Whether an asset is settled: its `classification.status` is `completed` (moderation decided it)
 * or `failed`. `assets.waitForDecision` returns at the first such state.
 */
export const isAssetDecided = (asset: Pick<UploadedAsset, "classification">): boolean =>
  asset.classification.status === "completed" || asset.classification.status === "failed";

/** A signal that aborts when any of `signals` does. */
export const anySignal = (signals: AbortSignal[]): AbortSignal => {
  if (typeof AbortSignal.any === "function") return AbortSignal.any(signals);
  const controller = new AbortController();
  for (const signal of signals) {
    if (signal.aborted) controller.abort(signal.reason);
    else signal.addEventListener("abort", () => controller.abort(signal.reason), { once: true });
  }
  return controller.signal;
};

export const DECISION_POLL_FIRST_DELAY_MS = 500;
export const DECISION_POLL_DELAY_FACTOR = 1.5;
export const DECISION_POLL_MAX_DELAY_MS = 2_000;
export const DEFAULT_DECISION_TIMEOUT_MS = 60_000;

/**
 * Retrieves an asset until it is settled (see `isAssetDecided`), waiting 0.5s between checks and
 * 1.5 times longer each time, up to 2s. Rejects with `sdk/timeout` once `timeoutMs` passes
 * without one, or the call's `deadlineAt`, whichever comes first.
 */
/** The longest a check holds for a decision (`waitTimeout`), in seconds: the API's limit. */
export const DECISION_WAIT_MAX_SECONDS = 30;

/**
 * Waits for an asset's decision. Each check asks the API to hold its answer until the decision is
 * made (`retrieve`'s `waitTimeout`, the whole seconds left, at most 30); with under a second left
 * it checks plainly. A check that comes back pending before its `waitTimeout` has passed (a mock,
 * or a proxy that doesn't hold) is followed by a wait, the first 500 ms and each later one 1.5
 * times longer, at most 2 s, so checks never run back to back.
 */
export const pollForDecision = async <A extends Asset | UploadedAsset = Asset>(
  retrieve: (waitTimeoutSeconds: number | undefined) => Promise<A>,
  {
    timeoutMs = DEFAULT_DECISION_TIMEOUT_MS,
    signal,
    deadlineAt,
  }: Pick<WaitForAssetDecisionOptions, "timeoutMs" | "signal"> & { deadlineAt?: number },
  sleep: (ms: number, signal: AbortSignal | undefined) => Promise<void>,
  now: () => number = Date.now,
): Promise<A> => {
  if (!Number.isFinite(timeoutMs) || timeoutMs < 0) {
    throw invalidArgument("timeoutMs must be a non-negative number");
  }
  const started = now();
  const deadline = started + timeoutMs;
  let delay = DECISION_POLL_FIRST_DELAY_MS;
  for (;;) {
    if (signal?.aborted) {
      throw new CalmLensError(SDK_ERROR_CODES.CANCELLED, { message: "Request cancelled" });
    }
    const left = Math.min(deadline, deadlineAt ?? Number.POSITIVE_INFINITY) - now();
    const waitTimeout =
      left >= 1000 ? Math.min(DECISION_WAIT_MAX_SECONDS, Math.floor(left / 1000)) : undefined;
    const checked = now();
    const asset = await retrieve(waitTimeout);
    if (isAssetDecided(asset)) return asset;
    const held = waitTimeout !== undefined && now() - checked >= waitTimeout * 1000;
    const remaining = deadline - now();
    const wait = held ? 0 : Math.min(delay, remaining);
    // The next check must start before the call's deadline, too.
    if (remaining <= 0 || (deadlineAt !== undefined && now() + wait >= deadlineAt)) {
      throw new CalmLensError(SDK_ERROR_CODES.TIMEOUT, {
        message: `Asset ${asset.id} had no moderation decision after ${now() - started}ms (classification status: ${asset.classification.status}, moderation decision: ${asset.classification.moderation?.decision})`,
        details: {
          assetId: asset.id,
          classificationStatus: asset.classification.status,
          moderationDecision: asset.classification.moderation?.decision,
        },
      });
    }
    if (held) continue;
    await sleep(wait, signal);
    delay = Math.min(DECISION_POLL_MAX_DELAY_MS, delay * DECISION_POLL_DELAY_FACTOR);
  }
};
