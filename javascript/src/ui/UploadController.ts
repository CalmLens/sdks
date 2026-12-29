import CalmLensAppClient from "../client/CalmLensAppClient";
import { CalmLensError, SDK_ERROR_CODES } from "../client/CalmLensError";
import type {
  AssetModerationStatus,
  CalmLensAppClientOptions,
  UploadedAsset,
} from "../client/CalmLensTypes";
import { decodeClientToken } from "../contract/ClientToken.js";
import { HUMAN_CHECK_REQUIRED_ERROR_CODE } from "../contract/HumanCheck";
import type { ImageResizeOptions } from "./BrowserResize";
import { getMaxFileSize, isFileAccepted, type UploadOptionsByType } from "./FileAccept";
import type { WidgetIcons } from "./Icons";
import type { CalmLensMessages } from "./Messages";
import { createProgressFetch } from "./ProgressFetch";
import {
  clearResumableRecord,
  type ResumableUploadOptions,
  uploadFingerprint,
} from "./ResumableUpload";
import { isSafePreviewUri } from "./SafeUrl";
import { tokenRequestHeaders } from "./TokenRequest";

/**
 * Where a file is in the upload: picked and waiting for `start()` (with `autoUpload: false`),
 * waiting its turn, sending bytes, being moderated, or finished.
 */
export type UploadStage = "selected" | "queued" | "uploading" | "checking" | "complete" | "failed";

/**
 * A file to upload: a browser `File`, or a file on a phone, such as a `File` from
 * `expo-file-system`. Anything with a name, MIME type, size and bytes works.
 */
export interface UploadFile {
  readonly name: string;
  readonly type: string;
  readonly size: number;
  /** The file's local URI on a phone, such as `file:///…`, used for the image preview. */
  readonly uri?: string;
  /** Reads the file's bytes when its upload starts. */
  arrayBuffer(): Promise<ArrayBuffer>;
}

/** One file the uploader has picked, as the components render it. */
export interface UploadItem<F extends UploadFile = UploadFile> {
  /** A local ID for the file in this uploader, not the asset ID. */
  readonly key: string;
  readonly file: F;
  readonly stage: UploadStage;
  /** Sent bytes as a fraction from 0 to 1 while uploading, `null` when unknown. */
  readonly progress: number | null;
  /**
   * When waiting on a human check before sending bytes: `"waiting"` for an invisible check, or
   * `"interactive"` when the visitor must answer a challenge.
   */
  readonly humanCheck?: "waiting" | "interactive";
  /**
   * A local preview of an image file while it's checked: an object URL in browsers, or the file's
   * own URI on a phone.
   */
  readonly previewUrl?: string;
  readonly assetId?: string;
  /** The moderation status, when the uploader shows decisions to the uploader. */
  readonly status?: AssetModerationStatus;
  /**
   * Your app's message when `checkUpload` refused a finished upload, shown in the file's row in
   * place of the upload's outcome.
   */
  readonly refusal?: string;
  /**
   * Set when a finished upload doesn't meet the uploader's face rule (`faceDetection.require`), so
   * CalmLens doesn't deliver it: the key of the message its row shows.
   */
  readonly unmetRequirement?: UnmetRequirement;
  /**
   * Why the file failed: a `CalmLensError` code, or `file/not-accepted` and `file/too-large` when
   * the uploader refused the file before sending it.
   */
  readonly errorCode?: string;
  /** The size limit in bytes a file was over, with `file/too-large` or `upload/too-large`. */
  readonly limitBytes?: number;
  /** Whether a finished `pending` upload can re-check its status on `retry()`. */
  readonly canRetryCheck?: boolean;
}

/** Why an upload doesn't meet its uploader's face rule, which is also its message's key. */
export type UnmetRequirement =
  "face-detection/too-few" | "face-detection/too-many" | "face-detection/not-evaluated";

export interface UploadNotice {
  readonly code: "file/too-many" | "file/directory";
  readonly limit?: number;
}

/** A finished upload that wasn't blocked, which your app saves with its record. */
export interface CalmLensUpload<F extends UploadFile = UploadFile> {
  assetId: string;
  /** `undefined` when the uploader doesn't show decisions to the uploader. */
  status?: AssetModerationStatus;
  file: F;
}

export interface UploadSnapshot<F extends UploadFile = UploadFile> {
  readonly items: readonly UploadItem<F>[];
  /** Whether any file is still waiting, uploading or being checked. */
  readonly busy: boolean;
  readonly notice?: UploadNotice;
}

/** The part of `CalmLensAppClient` the uploader uses, which `MockCalmLensAppClient` also has. */
export interface UploadClient {
  assets: Pick<CalmLensAppClient["assets"], "create" | "retrieve">;
  /** The uploader's site theme; a client without it leaves the components' own look. */
  getTheme?: CalmLensAppClient["getTheme"];
  /** Runs the site's human check ahead of the uploads; a client without it checks when refused. */
  passHumanCheck?: CalmLensAppClient["passHumanCheck"];
}

/** A project's site theme, with its font and human-check mode, as `loadTheme` reads it. */
export type ProjectTheme = Awaited<ReturnType<CalmLensAppClient["getTheme"]>>;
export type UploaderTheme = ProjectTheme;

/** Theme requests of the default client, by API and project, shared by every component. */
const themeRequests = new Map<string, Promise<ProjectTheme>>();

/** What a custom `upload` function returns for each file. */
export interface CustomUploadResult {
  assetId: string;
  /** The moderation status, if your API returns it. */
  status?: AssetModerationStatus;
}

export interface CustomUploadContext {
  /** Aborted when the uploader cancels or removes the file. */
  signal: AbortSignal;
  /** Reports sent bytes, for the progress bar. `createProgressFetch` reports them for you. */
  onProgress: (sentBytes: number, totalBytes: number) => void;
}

/** How an uploader that takes one file lets people crop an image before it's sent. */
export interface CropOptions {
  /** Width divided by height, such as `1` for a square. Without it, any shape can be selected. */
  aspectRatio?: number;
  /**
   * The shapes to offer, the first already chosen. A `circle` is sent as a PNG with transparent
   * corners. Defaults to `["rectangle"]`.
   */
  shapes?: readonly ("rectangle" | "circle")[];
  /** Scales the image down until neither side is longer than this. */
  maxDimensionInPixels?: number;
}

export interface UploadControllerOptions<F extends UploadFile = UploadFile> {
  /** The project's ID, `proj_…`. Used to load theme and human-check settings. */
  projectId?: string;
  /** The uploader the files upload through. Not needed with `upload`. */
  uploaderId?: string;
  /**
   * Uploads each file your own way instead of through an uploader, for example through your
   * app's API, which creates the asset with its API key. The uploader still shows progress, the
   * decision and errors: throw a `CalmLensError` to show its code's message.
   */
  upload?: (file: F, context: CustomUploadContext) => Promise<CustomUploadResult>;
  /**
   * Checks a pending upload made with `upload`, returning its current moderation status. Without
   * it, a pending upload finishes as pending.
   */
  checkStatus?: (
    assetId: string,
    context: { signal: AbortSignal },
  ) => Promise<AssetModerationStatus | undefined>;
  /**
   * The client token, or a function that returns a fresh one for each file. Leave it out for
   * uploaders that anyone can upload to.
   */
  token?: string | ((file: F) => string | Promise<string>);
  /** Returns a fresh client token for each file. Takes precedence over a token endpoint. */
  getToken?: (file: F) => string | Promise<string>;
  /**
   * An endpoint on your server that returns `{ token }` for each file. It receives a `POST` with
   * the file's `{ name, type, size }` as JSON, with the page's cookies, and with the page's CSRF
   * token as `X-CSRF-Token` when the page has `<meta name="csrf-token">` (Rails, Laravel). Use
   * `token` instead for anything more custom.
   */
  tokenUrl?: string;
  /** File types to accept, comma-separated: `image`, `video/mp4`, `.pdf`. */
  accept?: string;
  /** The largest file to accept, in bytes. Your uploader's own limit still applies. */
  maxFileSizeInBytes?: number;
  /** @deprecated Use `maxFileSizeInBytes`, which wins when both are set. */
  maxFileSize?: number;
  /**
   * Options for one type of file, used instead of the ones for every file:
   * `{ video: { maxFileSizeInBytes: 50_000_000 } }`. Your uploader's own limits still apply.
   */
  byType?: UploadOptionsByType;
  /**
   * Lets people crop an image before it's sent, in the web uploader and when it takes one file:
   * with `multiple`, images are sent as they are. GIFs, SVGs and images the browser can't show
   * aren't cropped. File size limits apply to the cropped image.
   */
  crop?: boolean | CropOptions;
  /**
   * Resizes and/or re-encodes picked images in the browser before validation and upload.
   * Skips animated GIFs and SVGs. Never upscales smaller images.
   */
  resize?: ImageResizeOptions;
  /**
   * Persists multipart upload sessions across page reloads (`localStorage` by default in
   * browsers). Defaults to `true`; pass `false` to disable or an object with a custom `storage`.
   */
  resumable?: ResumableUploadOptions;
  /**
   * Upload files as soon as they're picked. Defaults to `true`. With `false`, picked files wait in
   * the `selected` stage until you call `start()`, for example when a form is submitted.
   */
  autoUpload?: boolean;
  /** Accept more than one file. Defaults to `false`; a new file then replaces the last one. */
  multiple?: boolean;
  /** The most files kept at once when `multiple` is on. Defaults to 10. */
  maxFiles?: number;
  /** How many files upload at the same time. Defaults to 3. */
  concurrency?: number;
  /**
   * How long to keep checking for a moderation decision, in milliseconds. Defaults to 15
   * seconds; anything still pending after that is settled by your server's webhook.
   */
  decisionTimeoutMs?: number;
  /** The CalmLens API base URL, for local development. */
  baseUrl?: string;
  /** The `fetch` used for uploader requests. When set, replaces the default XHR progress fetch. */
  fetch?: typeof fetch;
  /**
   * Runs the human check when the uploader's site asks visitors for one, resolving with its token
   * (see `CalmLensAppClientOptions.humanCheck`). `<calmlens-uploader>` sets one that shows
   * CalmLens's check.
   */
  humanCheck?: CalmLensAppClientOptions["humanCheck"];
  /** The CalmLens CDN base URL the default human check runs on, for local development. */
  cdnBaseUrl?: string;
  /**
   * The uploader's element, which the components set: the default human check shows just below
   * it, in the colour scheme its theme applied. Without it, the check shows at the bottom of the
   * window, in the page's colour scheme.
   */
  element?: () => HTMLElement | null | undefined;
  /** Replaces some or all of the text the uploader shows (such as `humanCheckPrompt`). */
  messages?: Partial<CalmLensMessages>;
  /** Your own icons, for the crop step the uploader shows. */
  icons?: WidgetIcons;
  /**
   * Creates the client for each upload. Defaults to `CalmLensAppClient`; tests can return a
   * `MockCalmLensAppClient` from `calmlens/testing` instead.
   */
  createClient?: (options: CalmLensAppClientOptions) => UploadClient;
  /**
   * Checks each finished upload that CalmLens accepted (not blocked, purged or short of the
   * uploader's face rule) before it counts as uploaded, such
   * as looking for a face in a profile picture. Return a message to refuse it: the file's row shows
   * the message and `onRejected` is called instead of `onUploaded`. Return nothing to accept it. A
   * check that throws refuses the upload with the `failed` message.
   */
  checkUpload?: (
    upload: CalmLensUpload<F>,
  ) => string | null | undefined | Promise<string | null | undefined>;
  /**
   * Called for each finished upload that wasn't rejected (see `onRejected`), and again with the new status
   * when `retry` checks one that was still pending.
   */
  onUploaded?: (upload: CalmLensUpload<F>) => void;
  /**
   * Called when moderation blocks or purges a file, it doesn't meet the uploader's face rule
   * (`item.unmetRequirement`), or `checkUpload` refuses it (`item.refusal`).
   */
  onRejected?: (item: UploadItem<F>) => void;
  /** Called when a file couldn't be uploaded. */
  onFailed?: (item: UploadItem<F>) => void;
  /** Called when the uploader removes a file, including a finished upload. */
  onRemoved?: (item: UploadItem<F>) => void;
}

const DEFAULT_MAX_FILES = 10;
const DEFAULT_CONCURRENCY = 3;
const DEFAULT_DECISION_TIMEOUT_MS = 15_000;
const PROGRESS_THROTTLE_MS = 80;
const PROGRESS_MIN_DELTA = 0.01;

/** A browser file or blob, which uploads as it is. A file with a `uri` is read for its bytes. */
const isBlob = (file: UploadFile): file is UploadFile & Blob =>
  !file.uri && typeof Blob !== "undefined" && file instanceof Blob;

/** An image preview for a picked file: its own URI, or an object URL for a browser file. */
const createPreviewUrl = (file: UploadFile) => {
  if (!file.type.startsWith("image/")) return undefined;
  if (file.uri) return isSafePreviewUri(file.uri) ? file.uri : undefined;
  return isBlob(file) && typeof URL.createObjectURL === "function"
    ? URL.createObjectURL(file)
    : undefined;
};

/** Releases an object URL `createPreviewUrl` made; a file's own URI is left alone. */
const revokePreviewUrl = (url: string | undefined) => {
  if (url?.startsWith("blob:")) URL.revokeObjectURL(url);
};

const isRejected = (status: AssetModerationStatus | undefined) =>
  status === "blocked" || status === "purged";

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });

/**
 * An upload as the uploader tracks it: its asset ID, its moderation status, whether it is settled
 * (no longer waiting to be processed) and whether its processing failed.
 */
type CheckedAsset = {
  id: string;
  status?: AssetModerationStatus;
  settled: boolean;
  failed?: boolean;
  failureReason?: string | null;
  unmetRequirement?: UnmetRequirement;
};

const FAILURE_REASON_ERROR_CODES: Record<string, string> = {
  "file-too-large": "file/too-large",
  "undecodable-content": "file/undecodable-content",
  "unsupported-format": "file/unsupported-format",
  "duration-limit": "file/duration-limit",
  "resolution-limit": "file/resolution-limit",
  "multiple-tracks": "file/multiple-tracks",
  "type-mismatch": "file/type-mismatch",
  "too-many-items": "file/too-many-items",
  "free-upload-text-limit": "usage/free-uploads-exhausted",
  "media-limit": "usage/media-limit",
  "uploads-paused": "usage/uploads-paused",
};

const failureReasonErrorCode = (reason: string | null | undefined): string | undefined =>
  reason ? FAILURE_REASON_ERROR_CODES[reason] : undefined;

const isTerminalHumanCheckError = (error: unknown): boolean => {
  if (!error || typeof error !== "object") return false;
  if ((error as { code?: unknown }).code === "turnstile/failed") {
    return true;
  }
  if (CalmLensError.isCalmLensError(error) && error.code === HUMAN_CHECK_REQUIRED_ERROR_CODE) {
    return isTerminalHumanCheckError(error.cause);
  }
  return false;
};

/** A custom upload is settled once it has a status other than `pending`, or reports none. */
const checkedCustomUpload = (id: string, status?: AssetModerationStatus): CheckedAsset => ({
  id,
  status,
  settled: status !== "pending",
});

/**
 * An uploader's upload is settled once its processing is `completed` or `failed`; its
 * moderation status is present only when the uploader reveals decisions.
 */
const checkedUploaderUpload = ({ id, classification }: UploadedAsset): CheckedAsset => ({
  id,
  status: classification.moderation ? (classification.moderation.decision ?? "pending") : undefined,
  settled: classification.status === "completed" || classification.status === "failed",
  failed: classification.status === "failed",
  failureReason: classification.failureReason,
  unmetRequirement:
    classification.faceDetection?.requirement === "not-met"
      ? `face-detection/${classification.faceDetection.unmetReason ?? "not-evaluated"}`
      : undefined,
});

let nextKey = 0;

/**
 * Uploads files through an uploader and tracks each one until it has a moderation
 * decision. It holds no UI: the React, Vue, Svelte and web components render its snapshot, and
 * you can render your own with `subscribe`, which also makes it a Svelte store.
 */
export type DefaultHumanCheckFactory<F extends UploadFile = UploadFile> = (
  options: UploadControllerOptions<F>,
  signal?: AbortSignal,
  onInteractive?: () => void,
) => CalmLensAppClientOptions["humanCheck"] | undefined;

/** Lets someone crop a picked file, or returns `undefined` when it isn't one to crop. */
export type CropStep<F extends UploadFile = UploadFile> = (
  file: F,
  options: UploadControllerOptions<F>,
  signal: AbortSignal,
) => Promise<F | undefined> | undefined;

/** Sees each file as it is sent, and returns what to call with the ID of the asset it becomes. */
export type SendingStep<F extends UploadFile = UploadFile> = (
  file: F,
) => ((assetId: string) => void) | undefined;

/** Optional client-side resize step run before file validation and upload. */
export type ResizeStep<F extends UploadFile = UploadFile> = (
  file: F,
  options: ImageResizeOptions,
  signal: AbortSignal,
) => Promise<F>;

/** Whether a client token was signed to skip the project's human check. */
const skipsHumanCheck = (token: unknown): boolean =>
  typeof token === "string" && decodeClientToken(token)?.claims.h === true;

export class UploadController<F extends UploadFile = UploadFile> {
  #options: UploadControllerOptions<F>;
  readonly #defaultHumanCheck?: DefaultHumanCheckFactory<F>;
  readonly #cropStep?: CropStep<F>;
  readonly #sendingStep?: SendingStep<F>;
  readonly #resizeStep?: ResizeStep<F>;
  #cropAbort?: AbortController;
  #snapshot: UploadSnapshot<F> = { items: [], busy: false };
  readonly #listeners = new Set<(snapshot: UploadSnapshot<F>) => void>();
  readonly #aborts = new Map<string, AbortController>();
  /** How to check each upload again, with the client and token it was uploaded with. */
  readonly #checks = new Map<
    string,
    (assetId: string, signal: AbortSignal) => Promise<CheckedAsset>
  >();
  /** How the uploader's site checks uploads, once its theme is loaded. */
  #siteHumanCheck?: UploaderTheme["humanCheck"];
  /** The project ID learned from the uploader's theme when omitted from options. */
  #siteProjectId?: string;
  /** The human check started when files were picked, while it runs. */
  #humanCheckRun?: Promise<unknown>;
  #humanCheckState?: "waiting" | "interactive";
  #humanCheckAbort?: AbortController;
  #humanCheckFailure?: unknown;

  constructor(
    options: UploadControllerOptions<F>,
    defaultHumanCheck?: DefaultHumanCheckFactory<F>,
    cropStep?: CropStep<F>,
    sendingStep?: SendingStep<F>,
    resizeStep?: ResizeStep<F>,
  ) {
    this.#cropStep = cropStep;
    this.#sendingStep = sendingStep;
    this.#resizeStep = resizeStep;
    this.#options = options;
    this.#defaultHumanCheck = defaultHumanCheck;
  }

  /** The current options. */
  get options(): Readonly<UploadControllerOptions<F>> {
    return this.#options;
  }

  /** Replaces the options, for example when a component's props change. */
  setOptions(options: UploadControllerOptions<F>): void {
    this.#options = options;
  }

  /**
   * The uploader's site theme, read once per uploader for every component on the page, or
   * `undefined` with a custom `upload`, without an `uploaderId` or with a client that can't read it.
   */
  async loadTheme(): Promise<ProjectTheme | undefined> {
    this.#siteHumanCheck = undefined;
    this.#siteProjectId = undefined;
    const theme = await this.#readTheme();
    // Files picked from now on start the site's human check at once (see `addFiles`).
    this.#siteHumanCheck = theme?.humanCheck ?? "off";
    this.#siteProjectId = theme?.projectId;
    return theme;
  }

  #resolvedProjectId(): string | undefined {
    const { projectId, token } = this.#options;
    if (projectId) return projectId;
    return (
      (typeof token === "string" ? decodeClientToken(token)?.claims.p : undefined) ??
      this.#siteProjectId
    );
  }

  async #readTheme(): Promise<ProjectTheme | undefined> {
    const { upload, uploaderId, createClient, baseUrl, fetch: customFetch } = this.#options;
    const projectId = this.#resolvedProjectId();
    if (upload || (!projectId && !uploaderId)) return undefined;
    if (createClient)
      return createClient({
        uploaderId: uploaderId ?? "",
        projectId,
        baseUrl,
        ...(customFetch ? { fetch: customFetch } : {}),
      }).getTheme?.();
    if (customFetch) {
      return new CalmLensAppClient({
        uploaderId: uploaderId ?? "",
        projectId,
        baseUrl,
        fetch: customFetch,
      }).getTheme();
    }
    const key = `${baseUrl ?? ""} ${projectId ?? `uploader:${uploaderId}`}`;
    let request = themeRequests.get(key);
    if (!request) {
      const pending = new CalmLensAppClient({
        uploaderId: uploaderId ?? "",
        projectId,
        baseUrl,
      }).getTheme();
      themeRequests.set(key, pending);
      // Share only an in-flight request across components; a settled one is forgotten so
      // remounting reads the project's current theme and humanCheck mode.
      const forget = () => {
        if (themeRequests.get(key) === pending) themeRequests.delete(key);
      };
      pending.then(forget, forget);
      request = pending;
    }
    return request;
  }

  getSnapshot = (): UploadSnapshot<F> => this.#snapshot;

  /**
   * Calls `listener` with the current snapshot now and after every change, and returns a
   * function that stops. This is the Svelte store contract, and works with React's
   * `useSyncExternalStore`.
   */
  subscribe = (listener: (snapshot: UploadSnapshot<F>) => void): (() => void) => {
    this.#listeners.add(listener);
    listener(this.#snapshot);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  /** Reports a non-item uploader notice (e.g. a dropped folder when no files were added). */
  setNotice(notice: UploadNotice | undefined): void {
    this.#set(this.#snapshot.items, notice);
  }

  /**
   * Adds files from a file input, a drop, a paste or a phone's picker, and starts uploading them,
   * or keeps them `selected` with `autoUpload: false`. With `crop`, an image is added once it's
   * cropped, and the file it replaces stays until then.
   */
  addFiles(files: Iterable<F> | ArrayLike<F>, noticeOverride?: UploadNotice): void {
    const { multiple, crop, accept, resize } = this.#options;
    const picked = Array.from(files as ArrayLike<F>);
    const [file] = picked;
    if (file) this.#cropAbort?.abort();
    const runAdd = (ready: readonly F[], notice?: UploadNotice, failure?: string) => {
      if (!failure && resize && this.#resizeStep && ready.length > 0) {
        const abort = new AbortController();
        Promise.all(
          ready.map((entry) =>
            isFileAccepted(entry, accept) ? this.#resizeStep!(entry, resize, abort.signal) : entry,
          ),
        ).then(
          (resized) => {
            if (!abort.signal.aborted) this.#add(resized, notice);
          },
          () => {
            if (!abort.signal.aborted) this.#add(ready, notice);
          },
        );
        return;
      }
      this.#add(ready, notice, failure);
    };
    if (!file || multiple || !crop || !isFileAccepted(file, accept)) {
      runAdd(picked, noticeOverride);
      return;
    }
    const abort = new AbortController();
    const cropping = this.#cropStep?.(file, this.#options, abort.signal);
    if (!cropping) {
      runAdd(picked, noticeOverride);
      return;
    }
    this.#cropAbort = abort;
    const notice: UploadNotice | undefined =
      picked.length > 1 ? { code: "file/too-many", limit: 1 } : noticeOverride;
    cropping.then(
      (cropped) => {
        if (cropped && !abort.signal.aborted) runAdd([cropped], notice);
      },
      () => {
        if (!abort.signal.aborted) runAdd([file], notice, "file/undecodable-content");
      },
    );
  }

  #add(files: readonly F[], noticeOverride?: UploadNotice, failure?: string): void {
    const {
      multiple = false,
      maxFiles = DEFAULT_MAX_FILES,
      accept,
      maxFileSize,
      maxFileSizeInBytes = maxFileSize,
      byType,
      autoUpload = true,
    } = this.#options;
    let picked = files;
    if (picked.length === 0) {
      if (noticeOverride) this.#set(this.#snapshot.items, noticeOverride);
      return;
    }
    let notice: UploadNotice | undefined = noticeOverride;
    if (!multiple) {
      if (picked.length > 1) notice = { code: "file/too-many", limit: 1 };
      picked = picked.slice(0, 1);
      for (const item of this.#snapshot.items) this.remove(item.key);
    }
    const limit = multiple ? maxFiles : 1;
    const room = limit - this.#snapshot.items.length;
    if (picked.length > Math.max(0, room)) {
      notice = { code: "file/too-many", limit };
    }
    const added = picked.slice(0, Math.max(0, room)).map((file): UploadItem<F> => {
      const key = `upload-${++nextKey}`;
      const previewUrl = createPreviewUrl(file);
      const limitBytes = getMaxFileSize(file, maxFileSizeInBytes, byType);
      const errorCode = failure
        ? failure
        : !isFileAccepted(file, accept)
          ? "file/not-accepted"
          : limitBytes !== undefined && file.size > limitBytes
            ? "file/too-large"
            : undefined;
      return errorCode
        ? {
            key,
            file,
            previewUrl,
            stage: "failed",
            progress: null,
            errorCode,
            ...(errorCode === "file/too-large" && { limitBytes }),
          }
        : { key, file, previewUrl, stage: autoUpload ? "queued" : "selected", progress: null };
    });
    this.#set([...this.#snapshot.items, ...added], notice);
    for (const item of added) if (item.stage === "failed") this.#options.onFailed?.(item);
    if (added.some((item) => item.stage !== "failed")) {
      if (!this.#humanCheckRun) this.#humanCheckFailure = undefined;
      this.#prepareHumanCheck();
    }
    this.#pump();
  }

  /**
   * Starts the site's human check as soon as files are picked, when the uploader's theme (loaded
   * by the components when they mount) says the site checks uploads, so they aren't refused first.
   * Uploads wait for it; one that fails here runs again when an upload is refused. Before the
   * theme is loaded, uploads find out from their refusal.
   */
  #prepareHumanCheck() {
    const mode = this.#siteHumanCheck;
    const { upload, uploaderId, createClient, baseUrl, fetch: customFetch } = this.#options;
    const projectId = this.#resolvedProjectId();
    if (this.#humanCheckRun || !mode || mode === "off" || upload || !uploaderId) return;
    // A fetched token's claims aren't known yet: its upload finds out (see #clientFor).
    if (skipsHumanCheck(this.#options.token)) return;
    const abort = new AbortController();
    const baseHumanCheck = this.#humanCheckRunner(abort.signal, () =>
      this.#setPreparedHumanCheck("interactive"),
    );
    if (!baseHumanCheck) return;
    this.#humanCheckAbort = abort;
    this.#humanCheckState = mode === "always" ? "interactive" : "waiting";
    const humanCheck: CalmLensAppClientOptions["humanCheck"] = async (required) => {
      this.#setPreparedHumanCheck(required.mode === "always" ? "interactive" : "waiting");
      return baseHumanCheck(required);
    };
    const options: CalmLensAppClientOptions = {
      uploaderId,
      projectId,
      baseUrl,
      humanCheck,
      ...(customFetch ? { fetch: customFetch } : {}),
    };
    const client = createClient ? createClient(options) : new CalmLensAppClient(options);
    const run = Promise.resolve(
      client.passHumanCheck?.({ mode, action: "upload" }, { signal: abort.signal }),
    )
      .then(
        () => undefined,
        (error) => {
          if (abort.signal.aborted || !isTerminalHumanCheckError(error)) return undefined;
          this.#humanCheckFailure = error;
          return error;
        },
      )
      .finally(() => {
        if (this.#humanCheckRun === run) {
          this.#humanCheckRun = undefined;
          this.#humanCheckAbort = undefined;
          this.#humanCheckState = undefined;
        }
      });
    this.#humanCheckRun = run;
  }

  #setPreparedHumanCheck(state: "waiting" | "interactive") {
    this.#humanCheckState = state;
    for (const item of this.#snapshot.items) {
      if (item.stage === "uploading" && item.humanCheck && item.humanCheck !== state) {
        this.#update(item.key, { humanCheck: state, progress: null });
      }
    }
  }

  /** The human check `humanCheck` sets, or the host's default check when available. */
  #humanCheckRunner(
    signal?: AbortSignal,
    onInteractive?: () => void,
  ): CalmLensAppClientOptions["humanCheck"] {
    return (
      this.#options.humanCheck ?? this.#defaultHumanCheck?.(this.#options, signal, onInteractive)
    );
  }

  /** Uploads every `selected` file, for an uploader with `autoUpload: false`. */
  start(): void {
    for (const item of this.#snapshot.items) {
      if (item.stage === "selected") this.#update(item.key, { stage: "queued" });
    }
    this.#pump();
  }

  /**
   * Tries a failed file again: an upload that finished but couldn't be checked is checked again,
   * anything else is uploaded again. A finished upload still `pending` is checked again too.
   */
  retry(key: string): void {
    const item = this.#find(key);
    if (!item || item.errorCode?.startsWith("file/") || item.refusal !== undefined) return;
    const pending = item.stage === "complete" && item.status === "pending";
    if (item.stage !== "failed" && !(pending && this.#checks.has(key))) return;
    this.#humanCheckFailure = undefined;
    this.#update(key, {
      stage: "queued",
      progress: null,
      humanCheck: undefined,
      errorCode: undefined,
      limitBytes: undefined,
      // Without a way to check it, the file is uploaded again as a new asset.
      assetId: this.#checks.has(key) ? item.assetId : undefined,
    });
    this.#pump();
  }

  /**
   * Stops a queued or running file and keeps it in the list as failed with `sdk/cancelled`, so
   * `retry` can upload it again. Finished files are left as they are.
   */
  cancel(key: string): void {
    const item = this.#find(key);
    if (
      !item ||
      (item.stage !== "queued" && item.stage !== "uploading" && item.stage !== "checking")
    )
      return;
    this.#aborts.get(key)?.abort();
    this.#aborts.delete(key);
    // A cancelled upload's client is aborted, so `retry` uploads the file again.
    this.#checks.delete(key);
    this.#update(key, {
      stage: "failed",
      progress: null,
      humanCheck: undefined,
      errorCode: SDK_ERROR_CODES.CANCELLED,
    });
    this.#pump();
  }

  /** Cancels a file's upload if it's running and removes it from the list. */
  remove(key: string): void {
    const item = this.#find(key);
    if (!item) return;
    this.#aborts.get(key)?.abort();
    this.#aborts.delete(key);
    this.#checks.delete(key);
    if (this.#options.uploaderId && this.#options.resumable !== false) {
      clearResumableRecord(
        this.#options.resumable,
        uploadFingerprint(this.#options.uploaderId, item.file as F & { lastModified?: number }),
      );
    }
    revokePreviewUrl(item.previewUrl);
    this.#set(this.#snapshot.items.filter((other) => other.key !== key));
    this.#options.onRemoved?.(item);
    this.#pump();
  }

  /** Cancels every upload and empties the list, without calling `onRemoved`. */
  clear(): void {
    this.#cropAbort?.abort();
    this.#humanCheckAbort?.abort();
    this.#humanCheckAbort = undefined;
    this.#humanCheckRun = undefined;
    this.#humanCheckState = undefined;
    this.#humanCheckFailure = undefined;
    for (const abort of this.#aborts.values()) abort.abort();
    this.#aborts.clear();
    this.#checks.clear();
    for (const item of this.#snapshot.items) revokePreviewUrl(item.previewUrl);
    this.#set([], undefined);
  }

  #find(key: string) {
    return this.#snapshot.items.find((item) => item.key === key);
  }

  #set(items: readonly UploadItem<F>[], notice: UploadNotice | undefined = this.#snapshot.notice) {
    const busy = items.some(
      (item) => item.stage === "queued" || item.stage === "uploading" || item.stage === "checking",
    );
    this.#snapshot = notice ? { items, busy, notice } : { items, busy };
    for (const listener of this.#listeners) listener(this.#snapshot);
  }

  #update(key: string, changes: Partial<UploadItem<F>>) {
    if (!this.#find(key)) return;
    this.#set(
      this.#snapshot.items.map((item) => (item.key === key ? { ...item, ...changes } : item)),
    );
  }

  #pump() {
    const limit = this.#options.concurrency ?? DEFAULT_CONCURRENCY;
    for (const item of this.#snapshot.items) {
      if (this.#aborts.size >= limit) return;
      if (item.stage === "queued" && !this.#aborts.has(item.key)) void this.#upload(item);
    }
  }

  async #upload({ key, file, assetId }: UploadItem<F>) {
    const abort = new AbortController();
    this.#aborts.set(key, abort);
    this.#update(
      key,
      this.#humanCheckRun
        ? { stage: "uploading", humanCheck: this.#humanCheckState ?? "waiting", progress: null }
        : { stage: "uploading", humanCheck: undefined, progress: 0 },
    );
    let lastProgressEmit = 0;
    let lastProgressValue: number | null = 0;
    let pendingProgress: number | null | undefined;
    let progressTimer: ReturnType<typeof setTimeout> | undefined;
    const clearProgressTimer = () => {
      if (progressTimer !== undefined) {
        clearTimeout(progressTimer);
        progressTimer = undefined;
      }
      pendingProgress = undefined;
    };
    const emitProgress = (progress: number | null) => {
      lastProgressEmit = typeof performance !== "undefined" ? performance.now() : Date.now();
      lastProgressValue = progress;
      pendingProgress = undefined;
      this.#update(key, { humanCheck: undefined, progress });
    };
    try {
      const onProgress = (sent: number, total: number) => {
        if (abort.signal.aborted) return;
        const next = total ? sent / total : null;
        const now = typeof performance !== "undefined" ? performance.now() : Date.now();
        if (
          lastProgressEmit === 0 ||
          next === null ||
          lastProgressValue === null ||
          next >= 1 ||
          (now - lastProgressEmit >= PROGRESS_THROTTLE_MS &&
            Math.abs(next - lastProgressValue) >= PROGRESS_MIN_DELTA)
        ) {
          clearProgressTimer();
          emitProgress(next);
          return;
        }
        pendingProgress = next;
        if (progressTimer === undefined) {
          progressTimer = setTimeout(
            () => {
              progressTimer = undefined;
              if (!abort.signal.aborted && pendingProgress !== undefined)
                emitProgress(pendingProgress);
            },
            Math.max(0, PROGRESS_THROTTLE_MS - (now - lastProgressEmit)),
          );
        }
      };
      let check = assetId ? this.#checks.get(key) : undefined;
      let asset: CheckedAsset;
      if (assetId && check) {
        this.#update(key, { stage: "checking", progress: null, humanCheck: undefined });
        asset = await check(assetId, abort.signal);
      } else {
        const client = await this.#clientFor(key, file, abort.signal, onProgress);
        const sent = this.#sendingStep?.(file);
        asset = await client.create();
        clearProgressTimer();
        if (abort.signal.aborted) return;
        sent?.(asset.id);
        check = client.retrieve;
        if (check) this.#checks.set(key, check);
        this.#update(key, {
          stage: "checking",
          progress: null,
          humanCheck: undefined,
          assetId: asset.id,
        });
      }
      const deadline =
        Date.now() + (this.#options.decisionTimeoutMs ?? DEFAULT_DECISION_TIMEOUT_MS);
      for (let delay = 1000; !asset.settled && check && Date.now() < deadline; delay *= 2) {
        await sleep(Math.min(delay, Math.max(0, deadline - Date.now())), abort.signal);
        if (abort.signal.aborted) return;
        asset = await check(asset.id, abort.signal);
      }
      if (abort.signal.aborted) return;
      if (asset.failed) {
        // Checking a failed upload again would find it failed, so `retry` uploads the file again.
        this.#checks.delete(key);
        const errorCode = failureReasonErrorCode(asset.failureReason);
        this.#update(key, {
          stage: "failed",
          progress: null,
          humanCheck: undefined,
          ...(errorCode ? { errorCode } : {}),
        });
        const item = this.#find(key);
        if (item) this.#options.onFailed?.(item);
        return;
      }
      const upload: CalmLensUpload<F> = { assetId: asset.id, status: asset.status, file };
      const { unmetRequirement } = asset;
      const rejected = isRejected(asset.status) || unmetRequirement !== undefined;
      const refusal = rejected ? undefined : await this.#refusal(upload);
      if (abort.signal.aborted) return;
      this.#update(key, {
        stage: "complete",
        humanCheck: undefined,
        status: asset.status,
        refusal,
        unmetRequirement,
        canRetryCheck: asset.status === "pending" && Boolean(check),
      });
      const item = this.#find(key);
      if (!item) return;
      if (rejected || refusal !== undefined) this.#options.onRejected?.(item);
      else this.#options.onUploaded?.(upload);
    } catch (error) {
      if (abort.signal.aborted) return;
      const errorCode = CalmLensError.isCalmLensError(error)
        ? error.code
        : SDK_ERROR_CODES.TRANSPORT_ERROR;
      const limitBytes = CalmLensError.isCalmLensError(error)
        ? (error.details as { limitBytes?: unknown } | undefined)?.limitBytes
        : undefined;
      if (errorCode === "uploader/origin-not-allowed" && typeof location !== "undefined") {
        // The visitor can't fix this; the site's developer looks in the console.
        console.warn(
          `CalmLens: this page's origin, ${location.origin}, isn't one of the origins of the uploader's site, so uploads from it are refused. Add it to the site's origins in the CalmLens portal.`,
        );
      }
      this.#update(key, {
        stage: "failed",
        progress: null,
        humanCheck: undefined,
        errorCode,
        limitBytes: typeof limitBytes === "number" ? limitBytes : undefined,
      });
      const item = this.#find(key);
      if (item) this.#options.onFailed?.(item);
    } finally {
      clearProgressTimer();
      if (this.#aborts.get(key) === abort) this.#aborts.delete(key);
      this.#pump();
    }
  }

  /** The app's message refusing a finished upload, from `checkUpload`, or `undefined` to accept it. */
  async #refusal(upload: CalmLensUpload<F>): Promise<string | undefined> {
    const check = this.#options.checkUpload;
    if (!check) return undefined;
    try {
      return (await check(upload)) ?? undefined;
    } catch {
      return "";
    }
  }

  /** Creates and checks one file's upload, through `upload` or the uploader. */
  async #clientFor(
    key: string,
    file: F,
    signal: AbortSignal,
    onProgress: (sent: number, total: number) => void,
  ): Promise<{
    create: () => Promise<CheckedAsset>;
    retrieve?: (assetId: string, retrySignal: AbortSignal) => Promise<CheckedAsset>;
  }> {
    const {
      upload,
      checkStatus,
      uploaderId,
      createClient,
      baseUrl,
      fetch: customFetch,
    } = this.#options;
    if (upload) {
      return {
        create: async () => {
          const { assetId, status } = await upload(file, { signal, onProgress });
          return checkedCustomUpload(assetId, status);
        },
        retrieve: checkStatus
          ? async (assetId, retrySignal) =>
              checkedCustomUpload(assetId, await checkStatus(assetId, { signal: retrySignal }))
          : undefined,
      };
    }
    if (!uploaderId) {
      throw new CalmLensError(SDK_ERROR_CODES.INVALID_CONFIG, {
        message: "The uploader needs an uploaderId or an upload function",
      });
    }
    const baseHumanCheck = this.#humanCheckRunner(signal, () => {
      const current = this.#find(key);
      if (current?.stage === "uploading" && current.humanCheck !== "interactive") {
        this.#update(key, { humanCheck: "interactive", progress: null });
      }
    });
    const humanCheck: CalmLensAppClientOptions["humanCheck"] | undefined = baseHumanCheck
      ? async (required) => {
          this.#update(key, {
            humanCheck: required.mode === "always" ? "interactive" : "waiting",
            progress: null,
          });
          try {
            return await baseHumanCheck(required);
          } finally {
            const current = this.#find(key);
            if (current?.stage === "uploading" && current.humanCheck) {
              this.#update(key, { humanCheck: undefined, progress: 0 });
            }
          }
        }
      : undefined;
    const token = await this.#tokenFor(file, signal);
    const skipHumanCheck = skipsHumanCheck(token);
    // The check started when the files were picked isn't needed after all.
    if (skipHumanCheck) this.#humanCheckAbort?.abort();
    const clientOptions: CalmLensAppClientOptions = {
      uploaderId,
      projectId: this.#resolvedProjectId(),
      token,
      baseUrl,
      humanCheck,
      resumable: this.#options.resumable,
      signal,
      ...(customFetch
        ? { fetch: customFetch }
        : {
            uploadFetch: createProgressFetch(onProgress, { totalBytes: file.size }) as typeof fetch,
          }),
    };
    const client = createClient
      ? createClient(clientOptions)
      : new CalmLensAppClient(clientOptions);
    return {
      create: async () => {
        // A check started when the files were picked finishes first, so this upload isn't refused.
        if (skipHumanCheck) {
          // Its token's signer let it skip the check, for automated tests.
        } else if (this.#humanCheckRun) {
          this.#update(key, {
            humanCheck: this.#humanCheckState ?? "waiting",
            progress: null,
          });
          const preparedError = await this.#humanCheckRun;
          if (signal.aborted) {
            throw new CalmLensError(SDK_ERROR_CODES.CANCELLED, {
              message: "The upload was cancelled",
            });
          }
          const current = this.#find(key);
          if (current?.stage === "uploading" && current.humanCheck) {
            this.#update(key, { humanCheck: undefined, progress: 0 });
          }
          if (preparedError !== undefined) throw preparedError;
        } else if (this.#humanCheckFailure !== undefined) {
          throw this.#humanCheckFailure;
        }
        const type = file.type || "application/octet-stream";
        return checkedUploaderUpload(
          await client.assets.create({
            name: file.name,
            content: isBlob(file)
              ? { data: file, type }
              : { uint8Array: new Uint8Array(await file.arrayBuffer()), type },
          }),
        );
      },
      retrieve: async (assetId, retrySignal) =>
        checkedUploaderUpload(await client.assets.retrieve({ assetId }, { signal: retrySignal })),
    };
  }

  async #tokenFor(file: F, signal: AbortSignal): Promise<string | undefined> {
    const { getToken, token, tokenUrl } = this.#options;
    if (getToken) return await getToken(file);
    if (typeof token === "function") return await token(file);
    if (token !== undefined) return token;
    if (!tokenUrl) return undefined;
    const fetchFn = this.#options.fetch ?? globalThis.fetch;
    const response = await fetchFn(tokenUrl, {
      method: "POST",
      headers: tokenRequestHeaders(tokenUrl),
      body: JSON.stringify({ name: file.name, type: file.type, size: file.size }),
      credentials: "same-origin",
      signal,
    });
    const body = (await response.json().catch(() => ({}))) as { token?: unknown; code?: unknown };
    if (!response.ok || typeof body.token !== "string") {
      throw new CalmLensError(typeof body.code === "string" ? body.code : "client-token/refused", {
        message: `Your token endpoint answered ${response.status} without a token`,
      });
    }
    return body.token;
  }
}

export const createUploadController = <F extends UploadFile = UploadFile>(
  options: UploadControllerOptions<F>,
  defaultHumanCheck?: DefaultHumanCheckFactory<F>,
  cropStep?: CropStep<F>,
  sendingStep?: SendingStep<F>,
  resizeStep?: ResizeStep<F>,
): UploadController<F> =>
  new UploadController(options, defaultHumanCheck, cropStep, sendingStep, resizeStep);

/**
 * The upload options a provider (`CalmLensProvider`, `provideCalmLens`, `setCalmLensContext`)
 * gives every uploader and upload hook beneath it.
 */
export type CalmLensProvidedOptions<F extends UploadFile = UploadFile> = Pick<
  UploadControllerOptions<F>,
  | "projectId"
  | "uploaderId"
  | "token"
  | "getToken"
  | "tokenUrl"
  | "baseUrl"
  | "cdnBaseUrl"
  | "createClient"
  | "upload"
  | "checkStatus"
>;

/** `options` over what a provider gives: an option an uploader sets (not `undefined`) wins. */
export const withProvidedOptions = <O extends object>(
  provided: CalmLensProvidedOptions<any> | undefined,
  options: O,
): O => {
  if (!provided) return options;
  const merged: Record<string, unknown> = { ...provided };
  for (const [key, value] of Object.entries(options)) {
    if (value !== undefined) merged[key] = value;
  }
  return merged as O;
};
