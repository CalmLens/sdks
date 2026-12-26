// Uploads that carry on when the person leaves the app: the JavaScript side of the native module.

import type { CustomUploadContext, CustomUploadResult, UploadFile } from "calmlens/app";

export type BackgroundUploadStatus =
  /** Queued, or waiting for a network or its next try. */
  | "waiting"
  /** On Android: it needs a new client token and nothing could supply one. It carries on when the app next opens. */
  | "waiting-for-token"
  | "uploading"
  /** CalmLens has the file: `assetId` is set. Moderation may still be running. */
  | "uploaded"
  /** It won't be sent again: `errorCode` says why. */
  | "failed"
  /** You cancelled it. Only listeners see this: a cancelled upload is forgotten. */
  | "cancelled";

/** An upload that carries on without the app, as it was when it was read. */
export interface BackgroundUpload {
  /** The upload's idempotency key, which names it on this device. */
  id: string;
  uploaderId: string;
  projectId: string | null;
  name: string;
  contentType: string;
  /** The file's size in bytes. */
  size: number;
  status: BackgroundUploadStatus;
  bytesSent: number;
  /** The asset, once the file has uploaded. */
  assetId: string | null;
  /** The API or SDK error code of the last failure, such as `upload/too-large`. */
  errorCode: string | null;
  /** A message for logs. */
  errorMessage: string | null;
  /** What you stored with the upload. It stays on the device. */
  metadata: Record<string, string>;
  /** When it was queued, in milliseconds since the Unix epoch. */
  createdAt: number;
}

export interface BackgroundUploadRequest {
  /** The uploader to upload through. It must take client tokens. */
  uploaderId: string;
  /** The file: `file://`, or `content://` on Android. It's read from disk, never into JavaScript. */
  uri: string;
  projectId?: string;
  /** The asset's name; the file's own by default. */
  name?: string;
  /** The MIME type; found from the file by default. */
  contentType?: string;
  /** A client token to start with, when you already have one. */
  token?: string;
  /** An endpoint on your server that answers a `POST` with `{ token }`. It works when JavaScript isn't running. */
  tokenUrl?: string;
  /** Your own values to find the upload by later, such as a post's ID. */
  metadata?: Record<string, string>;
  /** Your own ID for the upload, such as the photo's, so that a repeated tap doesn't upload it twice. */
  idempotencyKey?: string;
  baseUrl?: string;
}

export interface BackgroundUploadOptions {
  /**
   * Returns a client token from your server, when an upload has none or its token expired before it
   * started. `upload` is missing when iOS can't say which upload needs it. Return null when nobody
   * is signed in.
   */
  getToken?: (upload?: BackgroundUpload) => Promise<string | null>;
  /** Runs the project's human check and returns its token, while the app is open. */
  humanCheck?: (required: { mode: string; action: string }) => Promise<string>;
  /** The title of the notification that Android 14 and later show while uploading. */
  notificationTitle?: string;
  baseUrl?: string;
}

/** Stops a listener. */
export interface BackgroundUploadSubscription {
  remove(): void;
}

export interface BackgroundUploads {
  /** Whether this build of the app has the native module. */
  readonly isSupported: boolean;
  /** Says how uploads get their tokens. Call it once as your app starts, before the first screen. */
  configure(options: BackgroundUploadOptions): Promise<void>;
  /**
   * Queues a file. Call it while the app is on screen. Queuing an `idempotencyKey` that is waiting,
   * uploading or uploaded returns that upload; one that failed starts again.
   */
  enqueue(request: BackgroundUploadRequest): Promise<BackgroundUpload>;
  /** Every upload that hasn't been removed, oldest first. Finished uploads are kept for 7 days. */
  list(): Promise<BackgroundUpload[]>;
  get(id: string): Promise<BackgroundUpload | null>;
  /** Stops an unfinished upload and forgets it. */
  cancel(id: string): Promise<void>;
  /** Tries a failed upload again. Resolves to false when it hasn't failed or its file is gone. */
  retry(id: string): Promise<boolean>;
  /** Forgets a finished upload. Its asset stays in CalmLens. */
  remove(id: string): Promise<void>;
  /**
   * Cancels every unfinished upload and forgets the rest, those of `CalmLensPhotoEditor` too. Call it
   * when someone signs out.
   */
  clear(): Promise<void>;
  /** Carries on with unfinished uploads now, such as after the person signs in. */
  resume(): Promise<void>;
  /** Calls `listener` whenever an upload is queued, progresses, finishes or is cancelled. */
  addListener(listener: (upload: BackgroundUpload) => void): BackgroundUploadSubscription;
}

/** The native module: uploads and options cross as JSON. */
export interface NativeBackgroundUploads {
  configure(options: string): Promise<void>;
  enqueue(request: string): Promise<string>;
  list(): Promise<string>;
  get(id: string): Promise<string | null>;
  cancel(id: string): Promise<void>;
  retry(id: string): Promise<boolean>;
  remove(id: string): Promise<void>;
  clear(): Promise<void>;
  resume(): Promise<void>;
  answer(requestId: string, value: string | null, message: string | null): Promise<void>;
  addListener(event: "onChange", listener: (event: { upload: string }) => void): BackgroundUploadSubscription;
  addListener(event: "onRequest", listener: (event: NativeRequest) => void): BackgroundUploadSubscription;
}

type NativeRequest = { requestId: string } & (
  | { kind: "token"; upload?: string }
  | { kind: "humanCheck"; mode: string; action: string }
);

const parseUpload = (json: string): BackgroundUpload => {
  const upload = JSON.parse(json) as BackgroundUpload;
  // Swift leaves out what's nil.
  return {
    ...upload,
    projectId: upload.projectId ?? null,
    assetId: upload.assetId ?? null,
    errorCode: upload.errorCode ?? null,
    errorMessage: upload.errorMessage ?? null,
  };
};

const messageOf = (error: unknown) => (error instanceof Error && error.message) || String(error);

/** An error with a `code`, as the native module's have. */
export const codedError = (code: string, message: string): Error & { code: string } =>
  Object.assign(new Error(message), { code });

/** Background uploads over the native module, or null where the app was built without it. */
export const createBackgroundUploads = (
  native: NativeBackgroundUploads | null,
): BackgroundUploads => {
  let options: BackgroundUploadOptions = {};
  let answering: BackgroundUploadSubscription | undefined;

  const module = () => {
    if (native) return native;
    throw codedError(
      "sdk/invalid-config",
      "Background uploads need a build of the app that includes the native CalmLens module",
    );
  };

  const answer = async (request: NativeRequest): Promise<string | null> => {
    if (request.kind === "token") {
      const token = await options.getToken?.(
        request.upload ? parseUpload(request.upload) : undefined,
      );
      return token || null;
    }
    if (!options.humanCheck) throw new Error("No humanCheck was configured");
    return options.humanCheck({ mode: request.mode, action: request.action });
  };

  return {
    isSupported: native !== null,
    async configure(next) {
      const uploads = module();
      options = next;
      answering ??= uploads.addListener("onRequest", (request) => {
        answer(request).then(
          (value) => uploads.answer(request.requestId, value, null),
          (error: unknown) => uploads.answer(request.requestId, null, messageOf(error)),
        );
      });
      await uploads.configure(
        JSON.stringify({
          getsTokens: next.getToken !== undefined,
          runsHumanCheck: next.humanCheck !== undefined,
          notificationTitle: next.notificationTitle,
          baseUrl: next.baseUrl,
        }),
      );
    },
    async enqueue(request) {
      return parseUpload(await module().enqueue(JSON.stringify(request)));
    },
    async list() {
      if (!native) return [];
      return (JSON.parse(await native.list()) as unknown[]).map((upload) =>
        parseUpload(JSON.stringify(upload)),
      );
    },
    async get(id) {
      const upload = await native?.get(id);
      return upload ? parseUpload(upload) : null;
    },
    async cancel(id) {
      await module().cancel(id);
    },
    async retry(id) {
      return module().retry(id);
    },
    async remove(id) {
      await module().remove(id);
    },
    async clear() {
      await native?.clear();
    },
    async resume() {
      await module().resume();
    },
    addListener(listener) {
      return (
        native?.addListener("onChange", ({ upload }) => listener(parseUpload(upload))) ?? {
          remove() {},
        }
      );
    },
  };
};

/**
 * An `upload` option for `useCalmLensUpload` that sends each file natively from its `uri`, instead of
 * reading it into memory. Cancelling the item cancels its upload. A file without a `uri` is refused.
 */
export const createUriUpload =
  (uploads: BackgroundUploads) =>
  (request: Omit<BackgroundUploadRequest, "uri" | "name" | "contentType" | "idempotencyKey">) =>
  async (
    file: UploadFile,
    { signal, onProgress }: CustomUploadContext,
  ): Promise<CustomUploadResult> => {
    if (!file.uri) {
      throw codedError("sdk/invalid-argument", "The file has no uri to upload from");
    }
    const cancelled = () => codedError("sdk/cancelled", "The upload was cancelled");
    if (signal.aborted) throw cancelled();

    let id: string | undefined;
    // Events that arrive before `enqueue` says which upload is this file's.
    const early: BackgroundUpload[] = [];
    let settle: (upload: BackgroundUpload) => void = () => {};
    const finished = new Promise<BackgroundUpload>((resolve) => {
      settle = (upload) => {
        if (upload.status === "uploading") onProgress(upload.bytesSent, upload.size);
        if (["uploaded", "failed", "cancelled"].includes(upload.status)) resolve(upload);
      };
    });
    const listening = uploads.addListener((upload) => {
      if (id === undefined) early.push(upload);
      else if (upload.id === id) settle(upload);
    });
    const cancel = () => {
      if (id !== undefined) void uploads.cancel(id).catch(() => {});
    };
    signal.addEventListener("abort", cancel);
    try {
      const queued = await uploads.enqueue({
        ...request,
        uri: file.uri,
        name: file.name,
        contentType: file.type || undefined,
      });
      id = queued.id;
      if (signal.aborted) cancel();
      for (const upload of early) if (upload.id === id) settle(upload);
      const upload = await finished;
      if (upload.status === "cancelled") throw cancelled();
      if (upload.status === "failed" || !upload.assetId) {
        throw codedError(
          upload.errorCode ?? "sdk/transport-error",
          upload.errorMessage ?? "The upload failed",
        );
      }
      return { assetId: upload.assetId };
    } finally {
      signal.removeEventListener("abort", cancel);
      listening.remove();
    }
  };
