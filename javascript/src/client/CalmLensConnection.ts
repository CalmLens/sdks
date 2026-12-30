import type { AssetBinaryPayloadInput } from "../contract/AssetPayload.js";
import {
  assetToData,
  getAssetPayloadByteLength,
  validateAssetPayload,
} from "../contract/AssetPayload.js";
import { DOMAIN } from "../contract/SharedConstants.js";
import {
  assertValidIdempotencyKey,
  CalmLensError,
  invalidArgument,
  SDK_ERROR_CODES,
} from "./CalmLensError";
import { API_ERROR_CODES } from "./CalmLensErrorCodes";
import { type LogLevel, resolveLogLevel } from "./CalmLensLogging";
import { REQUEST_OPTION_KEYS } from "./CalmLensOptionKeys";
import type { CalmLensResponse } from "./CalmLensPagination";
import { CalmLensTransport, sleep, type TransportRequest } from "./CalmLensTransport";
import type {
  Asset,
  ConnectionOptions,
  CreateMultipartUploadPartOptions,
  MultipartUploadPartOptions,
  PreparedSubmitAssetOptions,
  RequestOptions,
  SubmitAssetOptions,
  UploadAssetPartOptions,
  UploadedAsset,
  UploaderSubmitAssetOptions,
} from "./CalmLensTypes";
import { randomUuid, stringifyQuery } from "./CalmLensUtils";

// Requests, uploads and response checks that `CalmLensServerClient` and `CalmLensAppClient`
// share. Each client keeps one `CalmLensConnection` privately, so credentials stay hidden.

export const DEFAULT_TIMEOUT_MS = 120_000;
/** How much longer than a held response's hold an attempt waits for it. */
export const HOLD_TIMEOUT_MARGIN_MS = 10_000;

/**
 * Where `calmlens/testing` puts its hooks in client options. Not part of the public API:
 * the mock clients run the real clients against their in-memory API with these.
 */
export const MOCK_HOOKS = Symbol.for("@calmlens/sdk.mockHooks");

/** How a mock client changes the real client it runs. */
export interface MockHooks {
  /** Waits (retry backoff, `waitForDecision` polls) without real time passing. */
  sleep: (ms: number, signal: AbortSignal | undefined) => Promise<void>;
  /** The clock `waitForDecision` reads, which only `sleep` moves on. */
  now: () => number;
  /** When an upload token is signed, in epoch milliseconds, and its nonce. */
  uploadTokenTime: () => { now: number; nonce: string };
  /** The CDN base URL when the options set none. */
  defaultCdnBaseUrl: string;
}

/** The mock hooks in client options, if a mock client set them. */
export const getMockHooks = (options: object): MockHooks | undefined =>
  (options as { [MOCK_HOOKS]?: MockHooks })[MOCK_HOOKS];
export const DEFAULT_MAX_RETRIES = 2;
/** Content larger than this is uploaded in parts of this size (`partSizeBytes`). */
export const DEFAULT_PART_SIZE_BYTES = 8 * 1024 * 1024;
/** `partSizeBytes` bounds: every part but the last is at least 5 MiB. */
export const MIN_PART_SIZE_BYTES = 5 * 1024 * 1024;
export const MAX_PART_SIZE_BYTES = 64 * 1024 * 1024;
/** The longest `idempotencyKey` of an upload sent in parts: each part's key adds `:part-<n>`. */
export const MAX_SPLIT_IDEMPOTENCY_KEY_LENGTH = 240;

/** Content the client can cut into parts and read again for a retry, with its size. */
interface SplittableContent {
  size: number;
  /** The bytes from `start` to `end` as a part payload. */
  slice(start: number, end: number): AssetBinaryPayloadInput;
}

const readAssetData = (payload: AssetBinaryPayloadInput) => {
  if (!payload || typeof payload !== "object") {
    throw invalidArgument("Invalid asset payload");
  }
  try {
    return assetToData(payload);
  } catch (error) {
    if (error instanceof Error && error.message === "Invalid asset payload") {
      throw new CalmLensError(SDK_ERROR_CODES.INVALID_ARGUMENT, {
        message: "Invalid asset payload: provide data, buffer, uint8Array, base64, or plainText",
        cause: error,
      });
    }
    throw error;
  }
};

/**
 * The size of content the client can split, read again and resend: bytes, base64 and Blobs.
 * Streams and Responses can be read only once, and text stays one request.
 */
const getSplittableContent = (content: AssetBinaryPayloadInput): SplittableContent | undefined => {
  if ("plainText" in content && content.plainText !== undefined) return undefined;
  if ("data" in content && content.data !== undefined) {
    const { data } = content;
    if (!(data instanceof Blob)) return undefined;
    return { size: data.size, slice: (start, end) => ({ data: data.slice(start, end) }) };
  }
  const size = getAssetPayloadByteLength(content);
  if (size === undefined) return undefined;
  let bytes: Uint8Array | undefined;
  return {
    size,
    slice: (start, end) => {
      if (!bytes) {
        const data = readAssetData(content);
        bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : (data as Uint8Array);
      }
      return { uint8Array: bytes.subarray(start, end) };
    },
  };
};

/** Whether `content` goes in parts: its size is known, it can be resent, and it's over a part. */
export const splitsIntoParts = (content: AssetBinaryPayloadInput, partSizeBytes: number) => {
  const splittable = getSplittableContent(content);
  return splittable !== undefined && splittable.size > partSizeBytes;
};
export const DEFAULT_MAX_RESPONSE_BYTES = 32 * 1024 * 1024;

/**
 * Bytes as a fetch body. They're sent as they are rather than in a Blob: React Native can't
 * build a Blob from bytes, and every fetch accepts a Uint8Array.
 */
const toBodyBytes = (value: Uint8Array): Uint8Array<ArrayBuffer> =>
  value.buffer instanceof ArrayBuffer ? (value as Uint8Array<ArrayBuffer>) : Uint8Array.from(value);

/** The bytes of an upload's content or part, as a Blob, bytes or a one-shot stream. */
const toUploadData = (
  payload: AssetBinaryPayloadInput,
): Blob | Uint8Array<ArrayBuffer> | ReadableStream<Uint8Array> => {
  const data = readAssetData(payload);
  if (data instanceof Response) {
    if (!data.body) {
      throw new CalmLensError(API_ERROR_CODES.UPLOAD_PAYLOAD_INVALID, {
        message: "Response upload data must have a body",
      });
    }
    return data.body;
  }
  if (data instanceof Blob) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (
    typeof data === "object" &&
    data !== null &&
    "getReader" in data &&
    typeof (data as ReadableStream).getReader === "function"
  ) {
    return data as ReadableStream<Uint8Array>;
  }
  if (data instanceof Uint8Array) return toBodyBytes(data);
  throw invalidArgument("Invalid asset payload");
};

/** An upload's bytes as a raw part body (parts after the first carry no options). */
const toRawUploadBody = (payload: AssetBinaryPayloadInput): BodyInit => toUploadData(payload);

const textEncoder = new TextEncoder();

/**
 * An upload form: `multipart/form-data` with the asset's fields as the JSON `options` part, then
 * the bytes as the `file` part. Asset fields never go in the URL, which proxies and servers log.
 * Native Blob composition preserves browser progress reporting. Bun drops disk-backed
 * parts from composite Blobs, so open a fresh framed stream on each attempt there.
 */
const toUploadForm = (
  options: Record<string, unknown>,
  payload: AssetBinaryPayloadInput & { type: string },
): { body: BodyInit | (() => BodyInit); contentType: string } => {
  const boundary = `calmlens-${randomUuid()}`;
  const head = `--${boundary}\r\nContent-Disposition: form-data; name="options"\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(options)}\r\n--${boundary}\r\nContent-Disposition: form-data; name="file"\r\nContent-Type: ${payload.type.replace(/[\r\n]/g, "")}\r\n\r\n`;
  const tail = `\r\n--${boundary}--\r\n`;
  const contentType = `multipart/form-data; boundary=${boundary}`;
  const input = toUploadData(payload);
  if (isBlob(input)) {
    if ("Bun" in globalThis)
      return { body: () => frameStream(input.stream(), head, tail), contentType };
    return { body: new Blob([head, input, tail], { type: contentType }), contentType };
  }
  const data = input;
  if (data instanceof Uint8Array) {
    const headBytes = textEncoder.encode(head);
    const tailBytes = textEncoder.encode(tail);
    const body = new Uint8Array(headBytes.length + data.length + tailBytes.length);
    body.set(headBytes);
    body.set(data, headBytes.length);
    body.set(tailBytes, headBytes.length + data.length);
    return { body, contentType };
  }
  return { body: frameStream(data, head, tail), contentType };
};

function frameStream(data: ReadableStream<Uint8Array>, head: string, tail: string) {
  const reader = data.getReader();
  let stage: "head" | "file" | "done" = "head";
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (stage === "head") {
        stage = "file";
        controller.enqueue(textEncoder.encode(head));
        return;
      }
      if (stage === "done") return;
      const { done, value } = await reader.read();
      if (!done) {
        if (value.byteLength) controller.enqueue(value);
        return;
      }
      stage = "done";
      controller.enqueue(textEncoder.encode(tail));
      controller.close();
    },
    cancel: (reason) => reader.cancel(reason),
  });
}

/** The options an upload sends, without the transport ones and without empty values. */
const uploadFields = (options: Record<string, unknown>) =>
  Object.fromEntries(
    UPLOAD_OPTION_KEYS.flatMap((key) =>
      options[key] === undefined || options[key] === null ? [] : [[key, options[key]]],
    ),
  );

/** The asset fields an upload carries in its body: the API refuses them in the query string. */
const UPLOAD_OPTION_KEYS = [
  "name",
  "processingOptions",
  "visibility",
  "metadata",
  "tags",
  "altText",
  "authorId",
  "context",
  "externalId",
  "overwrite",
  "returnExisting",
  "parentId",
  "externalUrl",
  "folderId",
  "folder",
  "uploaderId",
  "policyId",
] as const;

const setOptionalQueryValue = (params: URLSearchParams, key: string, value: unknown) => {
  if (value !== undefined && value !== null) params.set(key, String(value));
};

/**
 * Refuses an upload without a MIME type, with `upload/unsupported-type`: the request needs one to
 * name its content. Which types are accepted is the API's to decide.
 */
const assertUploadMimeType = (mimeType: unknown) => {
  if (typeof mimeType !== "string" || !mimeType.trim()) {
    throw new CalmLensError(API_ERROR_CODES.UPLOAD_UNSUPPORTED_TYPE, {
      message:
        "The upload has no type: pass a MIME type such as image/png, application/pdf or text/plain",
      details: { mimeType, source: "calmlens" },
    });
  }
};

export const invalidPayload = (message: string) =>
  new CalmLensError(API_ERROR_CODES.UPLOAD_PAYLOAD_INVALID, { message });

/**
 * Refuses base64 part bytes that don't decode on their own: each part must be the base64 of its
 * own bytes, not a slice of one base64 string. Part sizes and every other upload rule are the
 * API's to check.
 */
const assertPartDecodes = (part: AssetBinaryPayloadInput) => {
  // As a final part, only the base64 boundary is checked, not the minimum part size.
  const validation = validateAssetPayload(part, { multipart: true, isFinal: true });
  if (!validation.ok) throw invalidPayload(validation.error);
};

const isBlob = (value: unknown): value is Blob =>
  typeof Blob !== "undefined" && value instanceof Blob;

/** Plain text given without a type, which is `text/plain`, as the API defaults it. */
const isUntypedText = (content: unknown): content is { plainText: string; type?: undefined } =>
  !!content &&
  typeof content === "object" &&
  "plainText" in content &&
  (content as { type?: unknown }).type === undefined;

/** `{ data }` given without a type, whose Blob or File has its own. */
const isUntypedBlobData = (payload: unknown): payload is { data: Blob; type?: undefined } =>
  !!payload &&
  typeof payload === "object" &&
  isBlob((payload as { data?: unknown }).data) &&
  (payload as { type?: unknown }).type === undefined &&
  !!(payload as { data: Blob }).data.type;

/**
 * `content` as the `{ data, type }` or `{ plainText, type }` the rest of the client reads: a `Blob`
 * or `File` has its own type (and a File's name is the asset's when the options give none), as
 * does `{ data }` (and a `part`'s `{ data }`) holding one, and plain text without a type is
 * `text/plain`. Any other missing type is refused later with `upload/unsupported-type`.
 */
export const withContentObject = <T extends object>(options: T): T => {
  if (!options || typeof options !== "object") return options;
  if ("part" in options && isUntypedBlobData(options.part)) {
    const part = options.part;
    return { ...options, part: { ...part, type: part.data.type } } as T;
  }
  if (!("content" in options)) return options;
  const content = (options as { content: unknown }).content;
  if (isUntypedBlobData(content)) {
    return { ...options, content: { ...content, type: content.data.type } } as T;
  }
  if (isUntypedText(content)) {
    return { ...options, content: { ...content, type: "text/plain" } } as T;
  }
  if (!isBlob(content)) return options;
  if (!content.type) {
    throw invalidPayload(
      'The Blob has no type: create it with one, such as new Blob([bytes], { type: "image/png" }), or pass { data, type }',
    );
  }
  const fileName =
    typeof File !== "undefined" && content instanceof File ? content.name : undefined;
  const named = options as { name?: string };
  return {
    ...options,
    ...(named.name || !fileName ? {} : { name: fileName }),
    content: { data: content, type: content.type },
  } as T;
};

export const prepareSubmitAssetOptions = (
  input: SubmitAssetOptions | UploaderSubmitAssetOptions,
  { partSizeBytes = DEFAULT_PART_SIZE_BYTES }: { partSizeBytes?: number } = {},
): PreparedSubmitAssetOptions => {
  const options = withContentObject(input) as PreparedSubmitAssetOptions;
  if (!options || typeof options !== "object") {
    throw invalidArgument("Asset options are required");
  }
  if (!("content" in options) && !("url" in options) && !("part" in options)) {
    throw invalidPayload("Either file content, URL, or multipart part is required");
  }
  // `isFinal` belongs to a part: without one, the request has nowhere to carry it.
  if (!("part" in options) && "isFinal" in options) {
    throw invalidPayload("isFinal is only valid for multipart uploads");
  }
  if (!("part" in options) && ("totalSha256" in options || "parallelParts" in options)) {
    throw invalidArgument("totalSha256 and parallelParts are only used with part");
  }
  if ("content" in options) {
    assertUploadMimeType(options.content.type);
    const inParts = splitsIntoParts(options.content, partSizeBytes);
    if (inParts && (options.idempotencyKey?.length ?? 0) > MAX_SPLIT_IDEMPOTENCY_KEY_LENGTH) {
      throw invalidArgument(
        `idempotencyKey can be at most ${MAX_SPLIT_IDEMPOTENCY_KEY_LENGTH} characters for an upload sent in parts`,
      );
    }
  }
  if ("part" in options) {
    assertUploadMimeType(options.part.type);
    assertPartDecodes(options.part);
  }
  return options;
};

export const newIdempotencyKey = (): string => randomUuid();

/** How many parts of one upload are sent at once. */
const PARALLEL_PARTS = 4;

/** The SHA-256 checksum of a part's bytes, as the API takes it. */
const sha256OfPart = async (payload: AssetBinaryPayloadInput): Promise<string> => {
  const data = toUploadData(payload);
  const bytes = data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data;
  const digest = await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
};

/** The checksums of the parts an unfinished upload has, by part number. */
const receivedParts = (data: unknown): Map<number, string | null> => {
  const parts = (data as { parts?: unknown } | null)?.parts;
  if (!Array.isArray(parts)) {
    throw new CalmLensError(SDK_ERROR_CODES.INVALID_RESPONSE, {
      message: "Expected the parts of an upload",
      status: 200,
    });
  }
  return new Map(
    (parts as { partNumber: number; sha256: string | null }[]).map((part) => [
      part.partNumber,
      part.sha256,
    ]),
  );
};

/** Text content is small, so it keeps the API deadline; binary files may be arbitrarily large. */
const isTextPayload = (payload: AssetBinaryPayloadInput) => "plainText" in payload;

const hasStringStatus = (value: unknown): boolean =>
  !!value &&
  typeof value === "object" &&
  typeof (value as { status?: unknown }).status === "string";

const hasDecision = (data: Partial<Asset>): boolean => {
  const decision = data.classification?.moderation?.decision;
  return decision === null || typeof decision === "string";
};

const isAsset = (data: unknown): data is Asset =>
  !!data &&
  typeof data === "object" &&
  typeof (data as { id?: unknown }).id === "string" &&
  !!(data as { id: string }).id &&
  hasStringStatus((data as { classification?: unknown }).classification) &&
  hasStringStatus((data as { upload?: unknown }).upload) &&
  hasDecision(data as Partial<Asset>);

const isUploadedAsset = (data: unknown): data is UploadedAsset =>
  !!data &&
  typeof data === "object" &&
  typeof (data as { id?: unknown }).id === "string" &&
  !!(data as { id: string }).id &&
  hasStringStatus((data as { classification?: unknown }).classification) &&
  hasStringStatus((data as { upload?: unknown }).upload);

export const expectUploadedAsset = (data: unknown): UploadedAsset => {
  if (!isUploadedAsset(data)) {
    throw new CalmLensError(SDK_ERROR_CODES.INVALID_RESPONSE, {
      message: "Expected an uploaded asset response",
      status: 200,
    });
  }
  return data;
};

export const expectAsset = (data: unknown): CalmLensResponse<Asset> => {
  if (!isAsset(data)) {
    throw new CalmLensError(SDK_ERROR_CODES.INVALID_RESPONSE, {
      message: "Expected an asset response",
      status: 200,
    });
  }
  return data as CalmLensResponse<Asset>;
};

export type ResolvedConnectionOptions = Omit<ConnectionOptions, "baseUrl"> & { baseUrl: string };

/** The call a connection's requests belong to: the client method and its request options. */
export interface CallContext extends RequestOptions {
  /** The client method, such as `assets.retrieve`, for the attempt hook and logs. */
  operation?: string;
  /** When the call's `deadlineMs` passes, on the transport's clock. */
  deadlineAt?: number;
}

/** Checks one call's request options. */
export const validateCallOptions = (options: RequestOptions | undefined) => {
  if (options === undefined) return;
  if (!options || typeof options !== "object" || Array.isArray(options)) {
    throw invalidArgument("Request options must be an object");
  }
  const unknown = Object.keys(options).filter(
    (key) => !(REQUEST_OPTION_KEYS as readonly string[]).includes(key),
  );
  if (unknown.length) {
    throw invalidArgument(`Unknown request options: ${unknown.join(", ")}`, {
      options: unknown,
    });
  }
  const { timeoutMs, deadlineMs, maxRetries, idempotencyKey, headers, extraQuery, extraBody } =
    options;
  for (const [name, value] of Object.entries({ timeoutMs, deadlineMs })) {
    if (value !== undefined && (!Number.isSafeInteger(value) || value < 1)) {
      throw invalidArgument(`${name} must be a positive integer`);
    }
  }
  if (maxRetries !== undefined && (!Number.isSafeInteger(maxRetries) || maxRetries < 0)) {
    throw invalidArgument("maxRetries must be a non-negative integer");
  }
  if (idempotencyKey !== undefined) {
    if (typeof idempotencyKey !== "string")
      throw invalidArgument("idempotencyKey must be a string");
    assertValidIdempotencyKey(idempotencyKey);
  }
  for (const [name, value] of Object.entries({ headers, extraQuery, extraBody })) {
    if (value !== undefined && (!value || typeof value !== "object" || Array.isArray(value))) {
      throw invalidArgument(`${name} must be an object`);
    }
  }
  if (options.signal !== undefined && !(options.signal instanceof AbortSignal)) {
    throw invalidArgument("signal must be an AbortSignal");
  }
};

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

/** Fills in the default API base URL and drops trailing slashes. */
export const resolveConnectionOptions = <T extends ConnectionOptions>(
  options: T,
): T & { baseUrl: string } => ({
  ...options,
  baseUrl: (options.baseUrl ?? `https://api.${DOMAIN}/v1`).replace(/\/+$/, ""),
});

/** One client's transport, base URL and deadlines, and the requests both clients make. */
/** The most interrupted split uploads a client remembers; the oldest is forgotten first. */
const INTERRUPTED_UPLOADS_MAX = 1000;

/**
 * The explicit keys of split uploads this client started that did not finish, so only a call that
 * resumes one asks the API which parts it has. Kept in memory, the most recent
 * `INTERRUPTED_UPLOADS_MAX`; a resume in another process resends part 1, which the API replays.
 */
export class InterruptedUploads {
  readonly #keys = new Set<string>();

  has(key: string): boolean {
    return this.#keys.has(key);
  }

  add(key: string): void {
    // Re-adding moves the key to the newest end.
    this.#keys.delete(key);
    this.#keys.add(key);
    if (this.#keys.size > INTERRUPTED_UPLOADS_MAX) {
      this.#keys.delete(this.#keys.values().next().value as string);
    }
  }

  delete(key: string): void {
    this.#keys.delete(key);
  }
}

export class CalmLensConnection {
  readonly transport: CalmLensTransport;
  /** Set by a mock client; see `MOCK_HOOKS`. */
  readonly hooks: MockHooks | undefined;
  /** Shared by every call on the client. */
  readonly interruptedUploads: InterruptedUploads;

  /** The call this connection's requests belong to; empty for the client's own connection. */
  readonly call: CallContext;

  constructor(
    readonly options: ResolvedConnectionOptions,
    apiKey?: string,
    {
      readEnvironment = false,
      shared,
    }: {
      /** Whether `CALMLENS_LOG` may set the log level (the server client only). */
      readEnvironment?: boolean;
      shared?: {
        transport: CalmLensTransport;
        hooks: MockHooks | undefined;
        interruptedUploads: InterruptedUploads;
        call: CallContext;
      };
    } = {},
  ) {
    if (shared) {
      this.transport = shared.transport;
      this.hooks = shared.hooks;
      this.interruptedUploads = shared.interruptedUploads;
      this.call = shared.call;
      return;
    }
    this.call = {};
    this.interruptedUploads = new InterruptedUploads();
    const resolveFetch = () => {
      const fetchImpl = this.options.fetch ?? globalThis.fetch;
      if (typeof fetchImpl !== "function") {
        throw new CalmLensError(SDK_ERROR_CODES.NO_FETCH, {
          message: "No fetch implementation is available; pass one as the fetch option",
        });
      }
      return fetchImpl;
    };
    this.hooks = getMockHooks(options);
    const logLevel: LogLevel = resolveLogLevel(options.logLevel, readEnvironment);
    this.transport = new CalmLensTransport({
      apiKey,
      sleep: this.hooks?.sleep,
      fetch: ((input, init) => resolveFetch()(input, init)) as typeof fetch,
      signal: options.signal,
      maxRetries: options.maxRetries ?? DEFAULT_MAX_RETRIES,
      maxResponseBytes: options.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES,
      appInfo: options.appInfo,
      logLevel,
      logger: logLevel === "off" ? undefined : (options.logger ?? console),
      onAttempt: options.onAttempt,
      now: this.hooks?.now,
    });
  }

  /**
   * This connection for one call: its requests carry `operation` to the attempt hook and logs, and
   * follow `requestOptions` (checked here) over the client's.
   */
  forCall(operation: string | undefined, requestOptions?: RequestOptions): CalmLensConnection {
    validateCallOptions(requestOptions);
    // The deadline starts with the call; a call made within another keeps the earlier one.
    const deadlines = [
      this.call.deadlineAt,
      requestOptions?.deadlineMs === undefined ? undefined : this.now() + requestOptions.deadlineMs,
    ].filter((deadline): deadline is number => deadline !== undefined);
    return this.withCall({
      ...requestOptions,
      operation,
      deadlineAt: deadlines.length ? Math.min(...deadlines) : undefined,
    });
  }

  /** This connection with `call` over its call's settings, sharing its transport. */
  withCall(call: Partial<CallContext>): CalmLensConnection {
    return new CalmLensConnection(this.options, undefined, {
      shared: {
        transport: this.transport,
        hooks: this.hooks,
        interruptedUploads: this.interruptedUploads,
        call: { ...this.call, ...call },
      },
    });
  }

  /** The clock retries, deadlines and `waitForDecision` read; mock clients pass their own. */
  get now(): () => number {
    return this.hooks?.now ?? Date.now;
  }

  /** The call's transport settings, for a request built here or by the client. */
  callRequest(): Pick<TransportRequest, "operation" | "signal" | "maxRetries" | "deadlineAt"> {
    const { operation, signal, maxRetries, deadlineAt } = this.call;
    return { operation, signal, maxRetries, deadlineAt };
  }

  /** The call's extra headers under the SDK's own, which win. */
  callHeaders(headers: Record<string, string> | undefined): Record<string, string> | undefined {
    return this.call.headers ? { ...this.call.headers, ...headers } : headers;
  }

  /** The call's `extraBody` merged into a JSON body. */
  callBody(method: TransportRequest["method"], body: unknown): unknown {
    const { extraBody } = this.call;
    if (!extraBody) return body;
    if (method === "GET" || method === "HEAD") {
      throw invalidArgument("extraBody needs a request with a body");
    }
    if (body === undefined) return extraBody;
    if (!isPlainObject(body)) throw invalidArgument("extraBody needs a JSON object body");
    return { ...body, ...extraBody };
  }

  /** How the client waits between polls and retries. */
  get sleep(): (ms: number, signal: AbortSignal | undefined) => Promise<void> {
    return this.hooks?.sleep ?? sleep;
  }

  get timeoutMs() {
    return this.call.timeoutMs ?? this.options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  /** The URL of `path` (which may carry a query already) with `query` and the call's `extraQuery`. */
  url(path: string, query?: Record<string, unknown>): string {
    const search = [query, this.call.extraQuery]
      .map((values) => (values ? stringifyQuery(values) : ""))
      .filter(Boolean)
      .join("&");
    const separator = path.includes("?") ? "&" : "?";
    return `${this.options.baseUrl}${path}${search ? `${separator}${search}` : ""}`;
  }

  /** A JSON request whose deadline covers reading the response. */
  json<T>(
    method: TransportRequest["method"],
    path: string,
    {
      query,
      body,
      headers,
      idempotencyKey,
      holdMs,
      textBodies,
    }: {
      query?: Record<string, unknown>;
      body?: unknown;
      headers?: Record<string, string>;
      idempotencyKey?: string;
      /** How long the API may hold the response on purpose; the attempt's timeout covers it. */
      holdMs?: number;
      /** Resolves a body whose Content-Type isn't JSON as its text. */
      textBodies?: boolean;
    } = {},
  ): Promise<T> {
    const sent = this.callBody(method, body);
    return this.transport.json<T>({
      ...this.callRequest(),
      method,
      url: this.url(path, query),
      headers: this.callHeaders(
        sent === undefined ? headers : { ...headers, "Content-Type": "application/json" },
      ),
      body: sent === undefined ? undefined : JSON.stringify(sent),
      idempotencyKey: idempotencyKey ?? this.call.idempotencyKey,
      timeoutMs: holdMs
        ? Math.max(this.timeoutMs, holdMs + HOLD_TIMEOUT_MARGIN_MS)
        : this.timeoutMs,
      deadline: "body",
      textBodies,
    });
  }

  private upload(
    url: string,
    body: BodyInit | (() => BodyInit),
    headers: Record<string, string>,
    idempotencyKey: string,
    text: boolean,
  ): Promise<unknown> {
    return this.transport.json<unknown>({
      ...this.callRequest(),
      method: "POST",
      url,
      headers: this.callHeaders(headers),
      ...(typeof body === "function" ? { openBody: body } : { body }),
      idempotencyKey,
      timeoutMs: text ? this.timeoutMs : (this.call.timeoutMs ?? this.options.uploadTimeoutMs),
      deadline: "body",
      fetch: this.options.uploadFetch,
    });
  }

  /**
   * Uploads file content or a first multipart part to `uploadsPath` (`.../assets`). Plain text
   * goes as a JSON body; other content as an upload form, the asset's fields in its options part
   * and the bytes in its file part. Either way the query holds only transport values.
   */
  async submitUpload(
    uploadsPath: string,
    options: Exclude<PreparedSubmitAssetOptions, { url: string }>,
    wait: boolean,
    authHeaders: Record<string, string> = {},
  ): Promise<unknown> {
    const isMultipart = "part" in options;
    const payload = isMultipart ? options.part : options.content;
    const multipartOptions = options as Extract<
      PreparedSubmitAssetOptions,
      { part: CreateMultipartUploadPartOptions }
    >;
    const idempotencyKey =
      options.idempotencyKey ?? this.call.idempotencyKey ?? newIdempotencyKey();
    const fields = {
      ...uploadFields(options as unknown as Record<string, unknown>),
      ...this.call.extraBody,
    };

    const { sha256 } = payload as { sha256?: string };
    if (isTextPayload(payload)) {
      if (sha256 || multipartOptions.totalSha256 || multipartOptions.parallelParts) {
        throw invalidArgument(
          "sha256, totalSha256 and parallelParts can't be used with plainText: send the text's bytes",
        );
      }
      const { sizeInBytes: _size, ...text } = payload as AssetBinaryPayloadInput & {
        sizeInBytes?: number;
      };
      const body = isMultipart
        ? {
            ...fields,
            part: text,
            ...(multipartOptions.totalSizeInBytes === undefined
              ? {}
              : { totalSizeInBytes: multipartOptions.totalSizeInBytes }),
          }
        : { ...fields, content: text };
      return this.upload(
        this.url(uploadsPath, { wait }),
        JSON.stringify(body),
        { ...authHeaders, "Content-Type": "application/json" },
        idempotencyKey,
        true,
      );
    }

    const query = new URLSearchParams();
    query.set("wait", String(wait));
    query.set("contentType", payload.type);
    setOptionalQueryValue(
      query,
      "sizeInBytes",
      payload.sizeInBytes ?? getAssetPayloadByteLength(payload),
    );
    setOptionalQueryValue(query, "sha256", sha256);
    if (isMultipart) {
      const part = payload as CreateMultipartUploadPartOptions;
      query.set("partNumber", String(part.partNumber ?? 1));
      query.set("isFinal", String(part.isFinal ?? false));
      setOptionalQueryValue(query, "totalSizeInBytes", multipartOptions.totalSizeInBytes);
      setOptionalQueryValue(query, "totalSha256", multipartOptions.totalSha256);
      setOptionalQueryValue(query, "parallelParts", multipartOptions.parallelParts);
    }
    const form = toUploadForm(fields, payload);
    return this.upload(
      this.url(`${uploadsPath}?${query}`),
      form.body,
      {
        ...authHeaders,
        "Content-Type": form.contentType,
        "X-CalmLens-Upload": isMultipart ? "part" : "content",
      },
      idempotencyKey,
      false,
    );
  }

  /** Content larger than this is uploaded in parts. */
  get partSizeBytes(): number {
    return this.options.partSizeBytes ?? DEFAULT_PART_SIZE_BYTES;
  }

  /**
   * Uploads content larger than `partSizeBytes` in parts: the first to `uploadsPath` with the
   * upload's fields, the rest to `partPath(assetId)`. Each part carries its own Idempotency-Key
   * (`<key>:part-<n>`), so it is retried safely. With `resumes`, a repeated call with the same
   * explicit key resumes the upload. When this client remembers the key from a call that failed or
   * was cancelled (`interruptedUploads`), it first asks which parts the API has, with the first
   * part's options and an empty file (`Idempotency-Replay-Only`), and sends only the missing parts;
   * otherwise it sends part 1, which the API replays if it has it. A part the API already has is
   * skipped, and a final part that finds the upload already completed reads it back with
   * `retrieve`. With `partsTogether`, parts carry checksums and an API that supports it takes the
   * later ones several at once (`sendPartsTogether`).
   */
  async submitInParts(
    uploadsPath: string,
    options: Extract<PreparedSubmitAssetOptions, { content: unknown }>,
    wait: boolean,
    {
      authHeaders = {},
      partPath,
      onStarted,
      resumes = false,
      partsTogether = false,
      resumeFrom,
      onSessionCreated,
      onResumeFailed,
      onCompleted,
      retrieve,
    }: {
      authHeaders?: Record<string, string>;
      partPath: (assetId: string) => string;
      onStarted?: (assetId: string) => void;
      /**
       * Whether a key the caller chose can find an upload an earlier call started: true for API
       * keys. An uploader upload's keys belong to its new upload token, so none can.
       */
      resumes?: boolean;
      /** Whether to send parts with their checksums and, when the API can, several at once. */
      partsTogether?: boolean;
      /** Optional saved session to resume across page reloads before sending part 1. */
      resumeFrom?: {
        assetId: string;
        idempotencyKey: string;
        authHeaders?: Record<string, string>;
      };
      /** Called after part 1 creates a multipart upload session. */
      onSessionCreated?: (session: {
        assetId: string;
        idempotencyKey: string;
        partSizeBytes: number;
        expiresAt?: number;
      }) => void;
      /** Called if attempting to resume from `resumeFrom` failed and we fall back to part 1. */
      onResumeFailed?: () => void;
      /** Called once the multipart upload completes. */
      onCompleted?: () => void;
      /** Reads the asset back with `read`, this call's connection for a plain read. */
      retrieve: (
        assetId: string,
        read: CalmLensConnection,
        authHeadersOverride?: Record<string, string>,
      ) => Promise<unknown>;
    },
  ): Promise<unknown> {
    const { content, idempotencyKey, ...fields } = options;
    const source = getSplittableContent(content)!;
    const partSize = this.partSizeBytes;
    const count = Math.ceil(source.size / partSize);
    const explicitKey = idempotencyKey ?? this.call.idempotencyKey;
    let key = explicitKey ?? newIdempotencyKey();
    let effectiveAuthHeaders = authHeaders;
    const part = (partNumber: number) =>
      source.slice((partNumber - 1) * partSize, Math.min(partNumber * partSize, source.size));
    const { sha256: totalSha256 } = content as { sha256?: string };
    const firstSha256 = partsTogether ? await sha256OfPart(part(1)) : undefined;
    const sendFirst = (payload: AssetBinaryPayloadInput, headers: Record<string, string>) =>
      this.submitUpload(
        uploadsPath,
        {
          ...fields,
          part: {
            ...payload,
            type: content.type,
            sizeInBytes: Math.min(partSize, source.size),
            partNumber: 1,
            isFinal: false,
            sha256: firstSha256,
          },
          totalSizeInBytes: source.size,
          totalSha256,
          parallelParts: partsTogether || undefined,
          idempotencyKey: key,
        } as PreparedSubmitAssetOptions as Exclude<PreparedSubmitAssetOptions, { url: string }>,
        wait,
        headers,
      );
    // Only a key the caller chose can resume an upload. When this client saw an upload with it
    // fail or get cancelled, it first asks which parts the API has; a 204 means none.
    const tracked = resumes && explicitKey !== undefined;
    try {
      let resumedFromRecord = false;
      let existing: unknown;
      if (resumeFrom) {
        const savedHeaders = resumeFrom.authHeaders ?? authHeaders;
        try {
          const check = await retrieve(
            resumeFrom.assetId,
            this.withCall({
              operation: "assets.retrieve",
              idempotencyKey: undefined,
              extraBody: undefined,
            }),
            savedHeaders,
          );
          const candidate = expectUploadedAsset(check);
          if (candidate.upload.status === "completed") {
            onStarted?.(candidate.id);
            onCompleted?.();
            return check;
          }
          if (
            candidate.upload.status === "uploading" ||
            (typeof candidate.upload.partsReceived === "number" &&
              candidate.upload.partsReceived >= 1)
          ) {
            existing = check;
            key = resumeFrom.idempotencyKey;
            effectiveAuthHeaders = savedHeaders;
            resumedFromRecord = true;
          } else {
            onResumeFailed?.();
          }
        } catch {
          onResumeFailed?.();
        }
      }
      if (!existing && tracked && this.interruptedUploads.has(key)) {
        existing = await sendFirst(
          { uint8Array: new Uint8Array(0) },
          { ...authHeaders, "Idempotency-Replay-Only": "true" },
        );
      }
      const first = existing ?? (await sendFirst(part(1), effectiveAuthHeaders));
      const uploaded = expectUploadedAsset(first);
      const assetId = uploaded.id;
      onStarted?.(assetId);
      if (!resumedFromRecord && !existing) {
        onSessionCreated?.({
          assetId,
          idempotencyKey: key,
          partSizeBytes: partSize,
          expiresAt:
            typeof uploaded.upload.expiresAt === "number" ? uploaded.upload.expiresAt : undefined,
        });
      }
      if (existing && uploaded.upload.status === "completed") {
        if (tracked) this.interruptedUploads.delete(key);
        onCompleted?.();
        return first;
      }
      // Later parts are uploadPart's requests, as the attempt hook, logs and mock name them. The
      // call's extraBody went with the first part's fields; later parts' bodies are their bytes.
      const laterParts = this.withCall({ operation: "assets.uploadPart", extraBody: undefined });
      // A read within the upload's call and deadline, without the upload's key or body.
      const readBack = () =>
        retrieve(
          assetId,
          this.withCall({
            operation: "assets.retrieve",
            idempotencyKey: undefined,
            extraBody: undefined,
          }),
          effectiveAuthHeaders,
        );
      // An API that takes parts together says when the upload expires; others take them in order.
      if (partsTogether && typeof uploaded.upload.expiresAt === "number") {
        const completed = await this.sendPartsTogether(laterParts, {
          path: partPath(assetId),
          authHeaders: effectiveAuthHeaders,
          key,
          count,
          part,
          resumed: existing !== undefined,
          readBack,
        });
        if (tracked) this.interruptedUploads.delete(key);
        onCompleted?.();
        return completed;
      }
      let result: unknown = first;
      // Part 1 is always stored by now: carry on after the last part the API has.
      const received = uploaded.upload.partsReceived;
      const nextPart =
        typeof received === "number" && received >= 2 && received < count ? received + 1 : 2;
      for (let partNumber = nextPart; partNumber <= count; ) {
        const isFinal = partNumber === count;
        try {
          result = await laterParts.uploadPart(
            partPath(assetId),
            {
              part: { ...part(partNumber), partNumber, isFinal } as MultipartUploadPartOptions,
              idempotencyKey: `${key}:part-${partNumber}`,
            },
            effectiveAuthHeaders,
          );
          partNumber++;
        } catch (error) {
          if (!(error instanceof CalmLensError)) throw error;
          const expected = error.details?.expectedPartNumber;
          // The API already has the parts before `expected`: their responses were lost.
          if (
            error.code === API_ERROR_CODES.UPLOAD_PART_INVALID_NUMBER &&
            typeof expected === "number" &&
            expected > partNumber &&
            expected <= count
          ) {
            partNumber = expected;
            continue;
          }
          // The final part already arrived and completed the upload.
          if (isFinal && error.code === API_ERROR_CODES.UPLOAD_NOT_OPEN) {
            const completed = await readBack();
            if (tracked) this.interruptedUploads.delete(key);
            onCompleted?.();
            return completed;
          }
          // The whole upload resumes with its own key, not the part's.
          Object.assign(error, { idempotencyKey: key });
          throw error;
        }
      }
      if (tracked) this.interruptedUploads.delete(key);
      onCompleted?.();
      return result;
    } catch (error) {
      if (tracked) this.interruptedUploads.add(key);
      throw error;
    }
  }

  /**
   * Sends parts 2 and later several at once, each with its checksum, and resolves the completed
   * asset. A resumed upload sends only the parts the API doesn't have. The first failure stops the
   * rest.
   */
  private async sendPartsTogether(
    laterParts: CalmLensConnection,
    {
      path,
      authHeaders,
      key,
      count,
      part,
      resumed,
      readBack,
    }: {
      path: string;
      authHeaders: Record<string, string>;
      key: string;
      count: number;
      part: (partNumber: number) => AssetBinaryPayloadInput;
      resumed: boolean;
      readBack: () => Promise<unknown>;
    },
  ): Promise<unknown> {
    const stop = new AbortController();
    const { signal } = this.call;
    const sending = laterParts.withCall({
      signal: signal ? AbortSignal.any([signal, stop.signal]) : stop.signal,
    });
    let completed: unknown;
    let failure: { error: unknown } | undefined;
    try {
      const received = resumed
        ? receivedParts(
            await laterParts
              .withCall({ idempotencyKey: undefined })
              .json("GET", path, { headers: authHeaders }),
          )
        : new Map<number, string | null>();
      let next = 2;
      const sendParts = async () => {
        while (next <= count && !failure) {
          const partNumber = next++;
          try {
            const payload = part(partNumber);
            const sha256 = await sha256OfPart(payload);
            const stored = received.get(partNumber);
            if (stored === null || stored === sha256) continue;
            const result = await sending.uploadPart(
              path,
              {
                part: {
                  ...payload,
                  partNumber,
                  isFinal: partNumber === count,
                  sha256,
                } as MultipartUploadPartOptions,
                idempotencyKey: `${key}:part-${partNumber}`,
              },
              authHeaders,
            );
            if (expectUploadedAsset(result).upload.status === "completed") completed = result;
          } catch (error) {
            failure ??= { error };
            stop.abort();
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(PARALLEL_PARTS, count - 1) }, sendParts));
    } catch (error) {
      failure = { error };
    }
    if (completed) return completed;
    // Every part arrived, but the response that completed the upload was lost.
    if (!failure) return readBack();
    const { error } = failure;
    if (error instanceof CalmLensError) {
      if (error.code === API_ERROR_CODES.UPLOAD_NOT_OPEN) {
        const asset = await readBack().catch(() => undefined);
        if (asset && expectUploadedAsset(asset).upload.status === "completed") return asset;
      }
      // The whole upload resumes with its own key, not the part's.
      Object.assign(error, { idempotencyKey: key });
    }
    throw error;
  }

  /** Uploads the next part of a multipart upload to `partPath` (`.../assets/{id}/part`). */
  uploadPart(
    partPath: string,
    { part, wait, idempotencyKey }: Omit<UploadAssetPartOptions, "assetId">,
    authHeaders: Record<string, string> = {},
  ): Promise<unknown> {
    if (!part) throw invalidArgument("Part options are required");
    if (this.call.extraBody)
      throw invalidArgument("A part's body is its bytes: extraBody can't apply");
    assertPartDecodes(part);
    const query = new URLSearchParams({
      partNumber: String(part.partNumber),
      isFinal: String(part.isFinal ?? false),
    });
    if (wait !== undefined) query.set("wait", String(wait));
    setOptionalQueryValue(
      query,
      "sizeInBytes",
      part.sizeInBytes ?? getAssetPayloadByteLength(part as MultipartUploadPartOptions),
    );
    setOptionalQueryValue(query, "sha256", part.sha256);
    return this.upload(
      this.url(`${partPath}?${query}`),
      toRawUploadBody(part as AssetBinaryPayloadInput),
      { ...authHeaders, "X-CalmLens-Upload": "part" },
      idempotencyKey ?? this.call.idempotencyKey ?? newIdempotencyKey(),
      isTextPayload(part as AssetBinaryPayloadInput),
    );
  }
}
