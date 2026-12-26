import { describe, expect, it } from "bun:test";
import {
  type BackgroundUpload,
  createBackgroundUploads,
  createUriUpload,
  type NativeBackgroundUploads,
} from "../src/backgroundUploads";

const upload = (over: Partial<BackgroundUpload> = {}): BackgroundUpload => ({
  id: "u1",
  uploaderId: "upl_1",
  projectId: null,
  name: "photo.jpg",
  contentType: "image/jpeg",
  size: 100,
  status: "waiting",
  bytesSent: 0,
  assetId: null,
  errorCode: null,
  errorMessage: null,
  metadata: {},
  createdAt: 1,
  ...over,
});

/** The native side, with its events and what JavaScript answered. */
const fakeNative = () => {
  const listeners = new Map<string, Set<(event: never) => void>>();
  const answers = new Map<string, (answer: [string | null, string | null]) => void>();
  const enqueued: Array<Record<string, unknown>> = [];
  const cancelled: string[] = [];
  const calls: string[] = [];
  const configured: Array<Record<string, unknown>> = [];
  const emit = (name: string, event: unknown) =>
    listeners.get(name)?.forEach((listener) => listener(event as never));
  const native = {
    configure: async (options: string) => void configured.push(JSON.parse(options)),
    enqueue: async (request: string) => {
      enqueued.push(JSON.parse(request));
      return JSON.stringify(upload());
    },
    // As Swift encodes it: what's nil is left out.
    list: async () => '[{"id":"u1","status":"waiting","metadata":{}}]',
    get: async () => null,
    cancel: async (id: string) => {
      cancelled.push(id);
      emit("onChange", { upload: JSON.stringify(upload({ status: "cancelled" })) });
    },
    retry: async () => true,
    remove: async () => {},
    clear: async () => void calls.push("clear"),
    resume: async () => {},
    answer: async (id: string, value: string | null, message: string | null) =>
      answers.get(id)?.([value, message]),
    addListener: (name: string, listener: (event: never) => void) => {
      const all = listeners.get(name) ?? new Set();
      listeners.set(name, all.add(listener));
      return { remove: () => void all.delete(listener) };
    },
  } as unknown as NativeBackgroundUploads;
  return {
    native,
    enqueued,
    cancelled,
    calls,
    configured,
    change: (over: Partial<BackgroundUpload>) =>
      emit("onChange", { upload: JSON.stringify(upload(over)) }),
    ask: (request: Record<string, unknown>) =>
      new Promise<[string | null, string | null]>((resolve) => {
        answers.set("r1", resolve);
        emit("onRequest", { requestId: "r1", ...request });
      }),
    listening: (name: string) => listeners.get(name)?.size ?? 0,
  };
};

describe("background uploads", () => {
  it("answers a token request with the token for that upload", async () => {
    const fake = fakeNative();
    const uploads = createBackgroundUploads(fake.native);
    await uploads.configure({ getToken: async (asked) => `clct_${asked?.metadata.post}` });

    const answer = await fake.ask({
      kind: "token",
      upload: JSON.stringify(upload({ metadata: { post: "7" } })),
    });

    expect(answer).toEqual(["clct_7", null]);
    expect(fake.configured[0]).toEqual({ getsTokens: true, runsHumanCheck: false });
  });

  it("tells nobody being signed in from a token request that failed", async () => {
    const fake = fakeNative();
    const uploads = createBackgroundUploads(fake.native);
    await uploads.configure({ getToken: async () => null });
    expect(await fake.ask({ kind: "token" })).toEqual([null, null]);

    await uploads.configure({
      getToken: () => {
        throw new Error("offline");
      },
    });
    expect(await fake.ask({ kind: "token" })).toEqual([null, "offline"]);
  });

  it("runs the human check it was configured with last, once for each request", async () => {
    const fake = fakeNative();
    const uploads = createBackgroundUploads(fake.native);
    await uploads.configure({ humanCheck: async () => "old" });
    await uploads.configure({ humanCheck: async ({ mode, action }) => `${mode}-${action}` });

    const answer = await fake.ask({ kind: "humanCheck", mode: "always", action: "upload" });

    expect(answer).toEqual(["always-upload", null]);
    expect(fake.listening("onRequest")).toBe(1);
  });

  it("reads what a platform leaves out as null", async () => {
    const [listed] = await createBackgroundUploads(fakeNative().native).list();
    expect(listed).toMatchObject({ id: "u1", assetId: null, errorCode: null, projectId: null });
  });

  it("clears the native uploads on sign-out, and has none to clear on the web", async () => {
    const fake = fakeNative();
    await createBackgroundUploads(fake.native).clear();
    expect(fake.calls).toEqual(["clear"]);
    expect(await createBackgroundUploads(null).clear()).toBeUndefined();
  });

  it("refuses to queue where the native module is missing", async () => {
    const uploads = createBackgroundUploads(null);
    expect(uploads.isSupported).toBe(false);
    expect(await uploads.list()).toEqual([]);
    await expect(uploads.enqueue({ uploaderId: "upl_1", uri: "file:///a" })).rejects.toMatchObject({
      code: "sdk/invalid-config",
    });
  });
});

describe("uploading a hook's file from its uri", () => {
  const file = {
    name: "photo.jpg",
    type: "image/jpeg",
    size: 100,
    uri: "file:///photo.jpg",
    arrayBuffer: () => Promise.reject(new Error("The file was read into memory")),
  };
  const start = (picked: Omit<typeof file, "uri"> & { uri?: string } = file) => {
    const fake = fakeNative();
    const abort = new AbortController();
    const progress: number[] = [];
    const result = createUriUpload(createBackgroundUploads(fake.native))({ uploaderId: "upl_1" })(
      picked,
      { signal: abort.signal, onProgress: (sent) => void progress.push(sent) },
    );
    return { fake, abort, progress, result };
  };

  it("sends the uri, reports this upload's progress and resolves to its asset", async () => {
    const { fake, progress, result } = start();
    await Bun.sleep(0);
    fake.change({ status: "uploading", bytesSent: 40 });
    fake.change({ id: "other", status: "uploaded", assetId: "asset_other" });
    fake.change({ status: "uploaded", bytesSent: 100, assetId: "asset_1" });

    expect(await result).toEqual({ assetId: "asset_1" });
    expect(progress).toEqual([40]);
    expect(fake.enqueued).toEqual([
      { uploaderId: "upl_1", uri: "file:///photo.jpg", name: "photo.jpg", contentType: "image/jpeg" },
    ]);
    expect(fake.listening("onChange")).toBe(0);
  });

  it("keeps an upload that finishes before it's known which file it was", async () => {
    const { fake, result } = start();
    fake.change({ status: "uploaded", assetId: "asset_1" });
    expect(await result).toEqual({ assetId: "asset_1" });
  });

  it("fails with the upload's error code", async () => {
    const { fake, result } = start();
    await Bun.sleep(0);
    fake.change({ status: "failed", errorCode: "upload/too-large" });
    await expect(result).rejects.toMatchObject({ code: "upload/too-large" });
  });

  it("cancels the native upload when the hook cancels, even before it was queued", async () => {
    const { fake, abort, result } = start();
    abort.abort();
    await expect(result).rejects.toMatchObject({ code: "sdk/cancelled" });
    expect(fake.cancelled).toEqual(["u1"]);
  });

  it("refuses a file that has no uri", async () => {
    const { fake, result } = start({ ...file, uri: undefined });
    await expect(result).rejects.toMatchObject({ code: "sdk/invalid-argument" });
    expect(fake.enqueued).toEqual([]);
  });
});
