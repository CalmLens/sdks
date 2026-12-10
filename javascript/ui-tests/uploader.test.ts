import { afterEach, describe, expect, it, mock } from "bun:test";
import { waitFor, within } from "@testing-library/dom";
import { MockCalmLensAppClient } from "../src/testing";
import {
  type CalmLensUpload,
  createUploadController,
  type UploaderProps,
  type UploadItem,
} from "../src/ui/BrowserUpload";
import { BINDINGS, type Mounted } from "./bindings";

const PRESET_ID = "upl_4Lk8Qw2Xm9Rt5Vb3Nc7P";

// Messages named after their keys, so the tests check which message shows without pinning copy.
const messages = {
  allowed: "msg:allowed",
  blocked: "msg:blocked",
  pending: "msg:pending",
  failed: "msg:failed",
  "file/too-large": "msg:too-large",
  chooseFile: "msg:choose",
  chooseFiles: "msg:choose",
  chooseAnother: "msg:choose-another",
  retry: "msg:retry",
  remove: "msg:remove {name}",
  cancel: "msg:cancel {name}",
};

const photo = (name = "photo.png", size = 3) =>
  new File([new Uint8Array(size)], name, { type: "image/png" });

let mounted: Mounted | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

/** Drops files on the drop zone, the element around the choose button. */
const drop = (container: HTMLElement, files: File[]) => {
  const zone = within(container).getByRole("button", { name: messages.chooseFiles }).parentElement;
  const event = new Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", { value: { files } });
  zone?.dispatchEvent(event);
};

const statuses = (container: HTMLElement) =>
  within(container)
    .queryAllByRole("status")
    .map((status) => status.textContent);

/** An uploader client on the SDK's mock, deciding every upload as `outcome`. */
const mockPreset = (
  outcome: "allowed" | "blocked",
  mockOptions: ConstructorParameters<typeof MockCalmLensAppClient>[0]["mockOptions"] = {},
): Pick<UploaderProps, "uploaderId" | "token" | "createClient"> => ({
  uploaderId: PRESET_ID,
  token: "clut_test",
  createClient: (options) =>
    new MockCalmLensAppClient({
      ...options,
      mockOptions: { moderate: () => outcome, uploader: { access: "token" }, ...mockOptions },
    }),
});

it("keeps Web Component upload controls focused through progress and moves focus after removal", async () => {
  const uploader = document.createElement("calmlens-uploader");
  uploader.setAttribute("multiple", "");
  uploader.messages = messages;
  const progress = new Map<string, (sent: number, total: number) => void>();
  uploader.upload = (file, { onProgress, signal }) => {
    progress.set(file.name, onProgress);
    return new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
  };
  document.body.append(uploader);
  try {
    uploader.controller.addFiles([photo("first.png"), photo("second.png")]);
    await waitFor(() => expect([...progress.keys()]).toEqual(["first.png", "second.png"]));
    const view = within(uploader);
    const first = view.getByRole("button", { name: "msg:cancel first.png" });
    const second = view.getByRole("button", { name: "msg:cancel second.png" });
    first.focus();
    progress.get("first.png")!(1, 4);
    progress.get("second.png")!(2, 4);
    expect(document.activeElement).toBe(first);
    first.click();
    expect(view.queryByRole("button", { name: "msg:cancel first.png" })).toBeNull();
    expect(document.activeElement).toBe(second);
  } finally {
    uploader.remove();
  }
});

for (const binding of BINDINGS) {
  describe.skipIf(!binding.mountProvidedUploader)(`${binding.name} provider`, () => {
    it("gives the uploader beneath it the uploader and client", async () => {
      const uploaded: CalmLensUpload[] = [];
      mounted = binding.mountProvidedUploader!(mockPreset("allowed"), {
        messages,
        onUploaded: (upload) => uploaded.push(upload),
      });
      binding.pick(mounted, [photo()]);

      await waitFor(() => expect(statuses(mounted!.container)).toEqual(["msg:allowed"]));
      expect(uploaded.map(({ status }) => status)).toEqual(["allowed"]);
    });

    it("lets the uploader's own options win", async () => {
      mounted = binding.mountProvidedUploader!(mockPreset("allowed"), {
        ...mockPreset("blocked"),
        messages,
      });
      binding.pick(mounted, [photo()]);

      await waitFor(() => expect(statuses(mounted!.container)).toEqual(["msg:blocked"]));
    });
  });

  describe(`${binding.name} uploader`, () => {
    it("uploads a picked file through the uploader and reports the decision", async () => {
      const uploaded: CalmLensUpload[] = [];
      mounted = binding.mountUploader({
        ...mockPreset("allowed"),
        messages,
        onUploaded: (upload) => uploaded.push(upload),
      });
      binding.pick(mounted, [photo()]);

      await waitFor(() => expect(statuses(mounted!.container)).toEqual(["msg:allowed"]));
      expect(uploaded.map(({ status, file }) => [status, file.name])).toEqual([
        ["allowed", "photo.png"],
      ]);
      expect(uploaded[0]?.assetId).toMatch(/^asset_[0-9A-Za-z]{20}$/);
    });

    it("shows a blocked file as refused without reporting it as uploaded", async () => {
      const uploaded = mock();
      const rejected: UploadItem[] = [];
      mounted = binding.mountUploader({
        ...mockPreset("blocked"),
        messages,
        onUploaded: uploaded,
        onRejected: (item) => rejected.push(item),
      });
      binding.pick(mounted, [photo("bad.png")]);

      await waitFor(() => expect(statuses(mounted!.container)).toEqual(["msg:blocked"]));
      expect(rejected.map((item) => item.status)).toEqual(["blocked"]);
      expect(uploaded).not.toHaveBeenCalled();
    });

    it("refuses a file over the size limit without sending it, and removes it", async () => {
      const upload = mock(async () => ({ assetId: "a1" }));
      const removed: UploadItem[] = [];
      mounted = binding.mountUploader({
        upload,
        maxFileSize: 2,
        messages,
        onRemoved: (item) => removed.push(item),
      });
      binding.pick(mounted, [photo("big.png", 3)]);

      await waitFor(() => expect(statuses(mounted!.container)).toEqual(["msg:too-large"]));
      const view = within(mounted.container);
      expect(view.queryByRole("button", { name: messages.retry })).toBeNull();
      view.getByRole("button", { name: "msg:remove big.png" }).click();

      await waitFor(() => expect(statuses(mounted!.container)).toEqual([]));
      expect(removed.map((item) => item.file.name)).toEqual(["big.png"]);
      expect(upload).not.toHaveBeenCalled();
    });

    it("swaps the drop zone for the picked file, and back once it is removed", async () => {
      mounted = binding.mountUploader({
        upload: async () => ({ assetId: "a1", status: "allowed" }),
        messages,
      });
      const view = within(mounted.container);
      binding.pick(mounted, [photo("first.png")]);

      await waitFor(() => expect(statuses(mounted!.container)).toEqual(["msg:allowed"]));
      expect(view.queryByRole("button", { name: messages.chooseFile })).toBeNull();
      expect(
        (view.getByRole("button", { name: messages.chooseAnother }) as HTMLButtonElement).disabled,
      ).toBe(false);

      binding.pick(mounted, [photo("second.png")]);
      await waitFor(() =>
        expect(view.queryByRole("button", { name: "msg:remove second.png" })).not.toBeNull(),
      );
      expect(view.queryByRole("button", { name: "msg:remove first.png" })).toBeNull();
      view.getByRole("button", { name: "msg:remove second.png" }).click();

      await waitFor(() =>
        expect(view.queryByRole("button", { name: messages.chooseFile })).not.toBeNull(),
      );
      expect(view.queryByRole("button", { name: messages.chooseAnother })).toBeNull();
    });

    it("keeps picked files until start() with autoUpload off", async () => {
      const upload = mock(async () => ({ assetId: "a1", status: "allowed" as const }));
      const controller = createUploadController({ upload, autoUpload: false });
      mounted = binding.mountUploader({ controller, messages });
      binding.pick(mounted, [photo()]);

      await waitFor(() =>
        expect(controller.getSnapshot().items.map((item) => item.stage)).toEqual(["selected"]),
      );
      within(mounted.container).getByRole("button", { name: "msg:remove photo.png" });
      expect(upload).not.toHaveBeenCalled();
      expect(statuses(mounted.container)).toEqual([]);

      controller.start();
      await waitFor(() => expect(statuses(mounted!.container)).toEqual(["msg:allowed"]));
      expect(upload).toHaveBeenCalledTimes(1);
      controller.clear();
    });

    it("leaves the uploads of a controller it was given running when it unmounts", async () => {
      let signal: AbortSignal | undefined;
      const controller = createUploadController({
        upload: (_file, context) => {
          signal = context.signal;
          return new Promise(() => {});
        },
      });
      mounted = binding.mountUploader({ controller, messages });
      binding.pick(mounted, [photo()]);
      await waitFor(() => expect(signal).toBeDefined());
      mounted.unmount();
      mounted = undefined;

      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(signal?.aborted).toBe(false);
      controller.clear();
      expect(signal?.aborted).toBe(true);
    });

    it("retries a failed upload", async () => {
      let attempts = 0;
      mounted = binding.mountUploader({
        upload: async () => {
          if (++attempts === 1) throw new Error("Network down");
          return { assetId: "a1", status: "allowed" };
        },
        messages,
      });
      binding.pick(mounted, [photo()]);

      await waitFor(() => expect(statuses(mounted!.container)).toEqual(["msg:failed"]));
      within(mounted.container).getByRole("button", { name: messages.retry }).click();

      await waitFor(() => expect(statuses(mounted!.container)).toEqual(["msg:allowed"]));
      expect(attempts).toBe(2);
    });

    it("shows the bytes sent while a file uploads", async () => {
      const started = Promise.withResolvers<(sent: number, total: number) => void>();
      const result = Promise.withResolvers<{ assetId: string; status: "allowed" }>();
      mounted = binding.mountUploader({
        upload: (_file, { onProgress }) => {
          onProgress(0, 0);
          started.resolve(onProgress);
          return result.promise;
        },
        messages,
      });
      binding.pick(mounted, [photo()]);

      const progress = await started.promise;
      const view = within(mounted.container);
      const value = (bar: HTMLElement) =>
        bar instanceof HTMLProgressElement
          ? bar.position < 0
            ? null
            : bar.value
          : bar.hasAttribute("aria-valuenow")
            ? Number(bar.getAttribute("aria-valuenow"))
            : null;
      await waitFor(() => expect(value(view.getByRole("progressbar"))).toBeNull());
      progress(1, 4);
      await waitFor(() => expect(value(view.getByRole("progressbar"))).toBe(25));
      result.resolve({ assetId: "a1", status: "allowed" });
      await waitFor(() => expect(view.queryByRole("progressbar")).toBeNull());
    });

    it("uploads every file picked at once", async () => {
      const uploaded: string[] = [];
      mounted = binding.mountUploader({
        upload: async (file) => ({ assetId: file.name, status: "allowed" }),
        multiple: true,
        messages,
        onUploaded: ({ assetId }) => uploaded.push(assetId),
      });
      binding.pick(mounted, [photo("a.png"), photo("b.png")]);

      await waitFor(() => expect(uploaded.sort()).toEqual(["a.png", "b.png"]));
    });

    it.skipIf(!binding.acceptsDrops)("uploads every file dropped on it", async () => {
      const uploaded: string[] = [];
      mounted = binding.mountUploader({
        upload: async (file) => ({ assetId: file.name, status: "allowed" }),
        multiple: true,
        messages,
        onUploaded: ({ assetId }) => uploaded.push(assetId),
      });
      drop(mounted.container, [photo("a.png"), photo("b.png")]);

      await waitFor(() => expect(uploaded.sort()).toEqual(["a.png", "b.png"]));
    });

    it("ignores files while disabled", async () => {
      const upload = mock(async () => ({ assetId: "a1" }));
      mounted = binding.mountUploader({ upload, disabled: true, messages });
      const choose = within(mounted.container).getByRole("button", { name: messages.chooseFiles });
      expect((choose as HTMLButtonElement).disabled).toBe(true);
      if (binding.acceptsDrops) drop(mounted.container, [photo()]);
      else binding.pick(mounted, [photo()]);

      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(upload).not.toHaveBeenCalled();
      expect(statuses(mounted.container)).toEqual([]);
    });

    it("cancels uploads still running when it unmounts", async () => {
      let signal: AbortSignal | undefined;
      mounted = binding.mountUploader({
        upload: (_file, context) => {
          signal = context.signal;
          return new Promise(() => {});
        },
        messages,
      });
      binding.pick(mounted, [photo()]);
      await waitFor(() => expect(signal).toBeDefined());
      mounted.unmount();
      mounted = undefined;

      await waitFor(() => expect(signal?.aborted).toBe(true));
    });
  });
}

describe("the site's human check", () => {
  it("runs CalmLens's check once for files refused together, then uploads them with its pass", async () => {
    const uploads: { pass: string | null }[] = [];
    const exchanges: { token: string | null }[] = [];
    const api = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      const request = { headers: new Headers(init?.headers) };
      const path = new URL(url).pathname;
      if (path === `/v1/uploaders/${PRESET_ID}/human-check`) {
        exchanges.push({ token: request.headers.get("x-turnstile-token") });
        return Response.json({ pass: "clhp_ok", expiresAt: Date.now() + 600_000 });
      }
      const pass = request.headers.get("x-calmlens-human-pass");
      uploads.push({ pass });
      if (pass !== "clhp_ok") {
        return Response.json(
          {
            code: "human-check/required",
            message: "check",
            details: { mode: "always", action: "upload" },
          },
          { status: 403 },
        );
      }
      return Response.json({
        id: `ast_${uploads.length}`,
        upload: { status: "completed" },
        classification: { status: "completed", moderation: { decision: "allowed" } },
      });
    }) as typeof fetch;
    const controller = createUploadController({
      uploaderId: PRESET_ID,
      baseUrl: "https://api.test/v1",
      multiple: true,
      createClient: (options) =>
        new CalmLensAppClient({ ...options, fetch: api, uploadFetch: api, maxRetries: 0 }),
    });
    controller.addFiles([photo("a.png"), photo("b.png")]);

    // One check for both files, shown because the site always shows it.
    const dialog = await waitFor(() => within(document.body).getByRole("dialog"));
    const frame = within(dialog).getByTitle("Human check") as HTMLIFrameElement;
    const src = new URL(frame.src);
    expect(`${src.origin}${src.pathname}`).toBe("https://cdn.calmlens.com/v1/embed/human-check");
    expect(src.searchParams.get("action")).toBe("upload");
    expect(src.searchParams.get("appearance")).toBe("always");
    await waitFor(() => expect(uploads.filter((u) => u.pass === null)).toHaveLength(2));
    dispatchEvent(
      new MessageEvent("message", {
        data: { calmlensHumanCheck: 1, type: "token", token: "human-ok" },
        origin: "https://cdn.calmlens.com",
        source: frame.contentWindow,
      }),
    );

    await waitFor(() =>
      expect(controller.getSnapshot().items.map((item) => item.status)).toEqual([
        "allowed",
        "allowed",
      ]),
    );
    expect(exchanges).toEqual([{ token: "human-ok" }]);
    expect(uploads.filter((u) => u.pass === "clhp_ok")).toHaveLength(2);
    expect(within(document.body).queryByRole("dialog")).toBeNull();
    controller.clear();
  });
});
