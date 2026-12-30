import { afterEach, describe, expect, it, jest, mock, onTestFinished, spyOn } from "bun:test";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import CalmLensAppClient from "../src/client/CalmLensAppClient";
import type { RequestAttempt } from "../src/client/CalmLensTypes";
import { createMockApiKey, MockCalmLensAppClient, MockCalmLensServerClient } from "../src/testing";
import { humanCheckPosition } from "../src/ui/BrowserHumanCheck";
import {
  type CalmLensUpload,
  createUploadController,
  type UploaderProps,
  type UploadItem,
} from "../src/ui/BrowserUpload";
import { renderHumanCheck } from "../src/ui/comments/HumanCheck";
import { DEFAULT_MESSAGES, getUploadItemMessage } from "../src/ui/Messages";
import { BINDINGS, type Mounted } from "./bindings";

const PRESET_ID = "upl_4Lk8Qw2Xm9Rt5Vb3Nc7P";

// Messages named after their keys, so the tests check which message shows without pinning copy.
const messages = {
  allowed: "msg:allowed",
  blocked: "msg:blocked",
  pending: "msg:pending",
  failed: "msg:failed",
  "file/too-large": "msg:too-large",
  tooLargeLimit: "msg:too-large-limit {size}",
  "uploader/origin-not-allowed": "msg:origin-not-allowed",
  chooseFile: "msg:choose",
  chooseFiles: "msg:choose",
  chooseAnother: "msg:choose-another",
  retry: "msg:retry",
  remove: "msg:remove {name}",
  cancel: "msg:cancel {name}",
  useCamera: "msg:camera",
  "sdk/cancelled": "msg:cancelled",
  cropArea: "msg:crop-area",
  cropConfirm: "msg:crop-confirm",
  cropCancel: "msg:crop-cancel",
  cropFree: "msg:crop-free",
  cropSquare: "msg:crop-square",
  cropRotate: "msg:crop-rotate",
  cropReset: "msg:crop-reset",
};

/** Gives images a size and canvases a file, which happy-dom has neither of. */
const stubImages = (width: number, height: number) => {
  const drawn: number[][] = [];
  const canvas = { width: 0, height: 0 };
  const image = HTMLImageElement.prototype;
  const spies = [
    spyOn(image, "decode").mockResolvedValue(undefined),
    spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
      () =>
        ({
          drawImage: (_image: unknown, ...numbers: number[]) => drawn.push(numbers),
        }) as never,
    ),
    spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (
      this: HTMLCanvasElement,
      done,
      type,
    ) {
      Object.assign(canvas, { width: this.width, height: this.height });
      done(new Blob(["cropped"], { type }));
    }),
  ];
  const sizes = { naturalWidth: width, naturalHeight: height };
  const originals = Object.entries(sizes).map(([name, value]) => {
    const original = Object.getOwnPropertyDescriptor(image, name);
    Object.defineProperty(image, name, { configurable: true, get: () => value });
    return [name, original] as const;
  });
  onTestFinished(() => {
    for (const spy of spies) spy.mockRestore();
    for (const [name, original] of originals) {
      if (original) Object.defineProperty(image, name, original);
      else Reflect.deleteProperty(image, name);
    }
  });
  return { drawn, canvas };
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
  token: `clct_${btoa(JSON.stringify({ v: 1, p: "project-1", k: "clsk_mock", e: Date.now() + 3_600_000, u: { u: PRESET_ID } })).replaceAll("=", "")}.${"a".repeat(64)}`,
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
    // Cancelling keeps the row, to retry, with focus on its button, which now removes it.
    first.click();
    expect(view.queryByRole("button", { name: "msg:cancel first.png" })).toBeNull();
    const remove = view.getByRole("button", { name: "msg:remove first.png" });
    expect(document.activeElement).toBe(remove);
    view.getByRole("button", { name: messages.retry });
    remove.click();
    expect(view.queryByRole("button", { name: "msg:remove first.png" })).toBeNull();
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
    it("uses a custom fetch on POST /assets instead of XHR uploadFetch when provided", async () => {
      const requests: { url: string; method: string }[] = [];
      const customFetch = mock(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        const { pathname } = new URL(url);
        const method = init?.method ?? "GET";
        requests.push({ url: pathname, method });
        if (pathname.endsWith("/theme")) {
          return Response.json({ theme: null, humanCheck: "off" });
        }
        if (method === "POST" && pathname.endsWith("/assets")) {
          return Response.json(
            {
              id: "asset_custom_fetch",
              type: "image",
              upload: { status: "completed" },
              classification: { status: "completed", moderation: { decision: "allowed" } },
            },
            { status: 201 },
          );
        }
        return Response.json({}, { status: 404 });
      }) as unknown as typeof fetch;

      const uploaded: CalmLensUpload[] = [];
      mounted = binding.mountUploader({
        uploaderId: PRESET_ID,
        projectId: "proj_custom_fetch",
        token: mockPreset("allowed").token,
        baseUrl: "https://api.custom-fetch.test/v1",
        fetch: customFetch,
        messages,
        onUploaded: (upload) => uploaded.push(upload),
      });
      binding.pick(mounted, [photo("custom.png")]);

      await waitFor(() => expect(statuses(mounted!.container)).toEqual(["msg:allowed"]));
      expect(uploaded.map((entry) => entry.assetId)).toEqual(["asset_custom_fetch"]);
      expect(requests.some((req) => req.method === "POST" && req.url.endsWith("/assets"))).toBe(
        true,
      );
    });

    it("sends the part of an image that was kept, and nothing when cropping is cancelled", async () => {
      const { drawn, canvas } = stubImages(400, 200);
      const sent: File[] = [];
      mounted = binding.mountUploader({
        crop: { aspectRatio: 1, maxDimensionInPixels: 100 },
        messages,
        upload: async (file) => {
          sent.push(file);
          return { assetId: "asset_cropped", status: "allowed" };
        },
      });
      const view = within(mounted.container);
      binding.pick(mounted, [photo("wide.png")]);
      const area = await view.findByRole("group", { name: "msg:crop-area" });
      expect(document.activeElement).toBe(area);
      fireEvent.keyDown(area, { key: "ArrowLeft" });
      view.getByRole("button", { name: "msg:crop-confirm" }).click();
      await waitFor(() => expect(statuses(mounted!.container)).toEqual(["msg:allowed"]));

      // A square of the height, moved left of the middle by the key, at no more than 100 pixels.
      const [x, y, width, height] = drawn[0]!;
      expect([y, width, height]).toEqual([0, 200, 200]);
      expect(x).toBeLessThan(100);
      expect(canvas).toEqual({ width: 100, height: 100 });
      expect(await sent[0]!.text()).toBe("cropped");
      expect(sent[0]!.name).toBe("wide.png");

      // Cancelling keeps the file that is already there.
      binding.pick(mounted, [photo("other.png")]);
      (await view.findByRole("button", { name: "msg:crop-cancel" })).click();
      await waitFor(() => expect(view.queryByRole("group", { name: "msg:crop-area" })).toBeNull());
      expect(statuses(mounted.container)).toEqual(["msg:allowed"]);
      expect(sent).toHaveLength(1);
    });

    it("turns an image, changes its proportions, and starts again", async () => {
      stubImages(400, 200);
      const sent: File[] = [];
      mounted = binding.mountUploader({
        crop: true,
        messages,
        upload: async (file) => {
          sent.push(file);
          return { assetId: "asset_cropped", status: "allowed" };
        },
      });
      const view = within(mounted.container);
      const wide = photo("wide.png");
      binding.pick(mounted, [wide]);
      const area = await view.findByRole("group", { name: "msg:crop-area" });
      const button = (name: string) => view.getByRole("button", { name });
      const readSize = () => mounted!.container.querySelector("output")!.textContent;
      expect(area.contains(document.activeElement)).toBe(true);
      expect(button("msg:crop-free").getAttribute("aria-pressed")).toBe("true");
      expect(readSize()).toBe("400 × 200");
      button("msg:crop-rotate").click();
      expect(readSize()).toBe("200 × 400");
      button("msg:crop-square").click();
      expect(button("msg:crop-square").getAttribute("aria-pressed")).toBe("true");
      expect(readSize()).toBe("200 × 200");
      button("msg:crop-reset").click();
      expect(readSize()).toBe("400 × 200");
      expect(view.queryByRole("button", { name: "msg:crop-reset" })).toBeNull();
      button("msg:crop-confirm").click();
      await waitFor(() => expect(sent).toEqual([wide]));
    });

    it("sends an image that wasn't changed as it is, and doesn't crop several at once", async () => {
      stubImages(400, 200);
      const sent: File[] = [];
      const upload: UploaderProps["upload"] = async (file) => {
        sent.push(file);
        return { assetId: `asset_${sent.length}`, status: "allowed" };
      };
      const whole = photo("whole.png");
      mounted = binding.mountUploader({ crop: true, messages, upload });
      binding.pick(mounted, [whole]);
      (await within(mounted.container).findByRole("button", { name: "msg:crop-confirm" })).click();
      await waitFor(() => expect(sent).toEqual([whole]));
      mounted.unmount();

      mounted = binding.mountUploader({ crop: true, multiple: true, messages, upload });
      binding.pick(mounted, [photo("a.png"), photo("b.png")]);
      await waitFor(() =>
        expect(sent.map(({ name }) => name)).toEqual(["whole.png", "a.png", "b.png"]),
      );
    });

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

    it("shows the app's refusal of an allowed upload without reporting it as uploaded", async () => {
      const uploaded = mock();
      const rejected: UploadItem[] = [];
      const checked: string[] = [];
      mounted = binding.mountUploader({
        ...mockPreset("allowed"),
        messages,
        checkUpload: ({ status, file }) => {
          checked.push(`${status} ${file.name}`);
          return file.name === "landscape.png" ? "app:no face found" : undefined;
        },
        onUploaded: uploaded,
        onRejected: (item) => rejected.push(item),
      });
      binding.pick(mounted, [photo("landscape.png")]);

      await waitFor(() => expect(statuses(mounted!.container)).toEqual(["app:no face found"]));
      expect(checked).toEqual(["allowed landscape.png"]);
      expect(rejected.map((item) => [item.status, item.refusal])).toEqual([
        ["allowed", "app:no face found"],
      ]);
      expect(uploaded).not.toHaveBeenCalled();
      expect(within(mounted.container).queryByRole("button", { name: messages.retry })).toBeNull();
    });

    it("reports an upload the app's check accepts", async () => {
      const uploaded: CalmLensUpload[] = [];
      mounted = binding.mountUploader({
        ...mockPreset("allowed"),
        messages,
        checkUpload: async () => null,
        onUploaded: (upload) => uploaded.push(upload),
      });
      binding.pick(mounted, [photo("face.png")]);

      await waitFor(() => expect(statuses(mounted!.container)).toEqual(["msg:allowed"]));
      expect(uploaded.map(({ file }) => file.name)).toEqual(["face.png"]);
    });

    it("refuses a file over the size limit without sending it, naming the limit, and removes it", async () => {
      const upload = mock(async () => ({ assetId: "a1" }));
      const removed: UploadItem[] = [];
      mounted = binding.mountUploader({
        upload,
        maxFileSize: 2,
        messages,
        onRemoved: (item) => removed.push(item),
      });
      binding.pick(mounted, [photo("big.png", 3)]);

      await waitFor(() =>
        expect(statuses(mounted!.container)).toEqual(["msg:too-large-limit 2 B"]),
      );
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

    it("uploads every file dropped on it", async () => {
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
      drop(mounted.container, [photo()]);

      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(upload).not.toHaveBeenCalled();
      expect(statuses(mounted.container)).toEqual([]);
    });

    it("cancels a running upload, keeping its row to retry or remove", async () => {
      const upload = mock(
        (_file: File, { signal }: { signal: AbortSignal }) =>
          new Promise<{ assetId: string }>((_resolve, reject) => {
            signal.addEventListener("abort", () => reject(signal.reason), { once: true });
          }),
      );
      mounted = binding.mountUploader({ upload, messages });
      const { container } = mounted;
      binding.pick(mounted, [photo("a.png")]);
      await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));

      fireEvent.click(within(container).getByRole("button", { name: "msg:cancel a.png" }));
      await waitFor(() => expect(statuses(container)).toEqual(["msg:cancelled"]));
      expect(upload.mock.calls[0]![1].signal.aborted).toBe(true);
      fireEvent.click(within(container).getByRole("button", { name: messages.retry }));
      await waitFor(() => expect(upload).toHaveBeenCalledTimes(2));

      fireEvent.click(within(container).getByRole("button", { name: "msg:cancel a.png" }));
      await waitFor(() => expect(statuses(container)).toEqual(["msg:cancelled"]));
      fireEvent.click(within(container).getByRole("button", { name: "msg:remove a.png" }));
      await waitFor(() => expect(statuses(container)).toEqual([]));
    });

    it("opens the back camera from its own button and uploads what it takes", async () => {
      const uploaded: string[] = [];
      mounted = binding.mountUploader({
        upload: async (file) => ({ assetId: file.name, status: "allowed" }),
        camera: true,
        accept: "image/*",
        messages,
        onUploaded: ({ assetId }) => uploaded.push(assetId),
      });
      const { container } = mounted;
      const camera = container.querySelector<HTMLInputElement>("input[data-cl-camera]")!;
      expect(camera.getAttribute("capture")).toBe("environment");
      expect(camera.getAttribute("accept")).toBe("image/*");
      const opened = mock(() => {});
      camera.addEventListener("click", opened);
      // The stylesheet shows the button only where the main pointer is touch, which hides its
      // name from queries here, so it's found by its class.
      const button = container.querySelector<HTMLButtonElement>('button[data-cl-part="camera"]')!;
      expect(button.textContent).toBe(messages.useCamera);
      fireEvent.click(button);
      expect(opened).toHaveBeenCalledTimes(1);

      Object.defineProperty(camera, "files", { value: [photo("taken.png")], configurable: true });
      camera.dispatchEvent(new Event("change", { bubbles: true }));
      await waitFor(() => expect(uploaded).toEqual(["taken.png"]));
    });

    it("offers the file dialog asset types as MIME types, which is all it understands", async () => {
      const upload = mock(async (file: File) => ({
        assetId: file.name,
        status: "allowed" as const,
      }));
      mounted = binding.mountUploader({ upload, accept: "image,.pdf", messages });
      const { container } = mounted;
      const input = container.querySelector<HTMLInputElement>("input[type=file]")!;
      expect(input.getAttribute("accept")).toBe("image/*,.pdf");
    });

    it("has no camera button without camera", () => {
      mounted = binding.mountUploader({ upload: async () => ({ assetId: "a" }), messages });
      expect(mounted.container.querySelector('button[data-cl-part="camera"]')).toBeNull();
      expect(mounted.container.querySelector("input[data-cl-camera]")).toBeNull();
    });

    it("draws with the site's theme", async () => {
      mounted = binding.mountUploader({
        upload: async () => ({ assetId: "a" }),
        theme: {
          colorScheme: "dark",
          light: { primary: "#ff6600", surface: null },
          dark: { primary: "#ff6600", surface: null },
          radius: 4,
          fontFamily: null,
        },
        messages,
      });
      const uploader = mounted.container.querySelector<HTMLElement>('[data-cl-widget="uploader"]')!;
      await waitFor(() => expect(uploader.dataset.clScheme).toBe("dark"));
      expect(uploader.style.getPropertyValue("--calmlens-theme-primary")).toBe("#ff6600");
      expect(uploader.style.getPropertyValue("--calmlens-theme-radius")).toBe("4px");
    });

    /** An uploader on a mock site drawn in a dark theme, and the props that upload through it. */
    const onDarkSite = async () => {
      const server = new MockCalmLensServerClient({
        apiKey: createMockApiKey(),
        projectId: "proj_8fK2mQx7Lp4NvB3tRz9Y",
      });
      await server.projects.updateSettings({
        settings: {
          origins: [],
          theme: {
            colorScheme: "dark",
            dark: { primary: "#ff6600", surface: null },
            radius: 4,
          },
        },
      });
      const {
        uploaders: [uploader],
      } = await server.uploaders.ensure({
        uploaders: [{ key: "photos", name: "Photos", access: "token" }],
      });
      return {
        projectId: "proj_8fK2mQx7Lp4NvB3tRz9Y",
        uploaderId: uploader!.id,
        createClient: (options: ConstructorParameters<typeof MockCalmLensAppClient>[0]) =>
          new MockCalmLensAppClient({ ...options, mockOptions: { server } }),
      } satisfies Pick<UploaderProps, "projectId" | "uploaderId" | "createClient">;
    };

    it("draws with its site's theme when given none", async () => {
      mounted = binding.mountUploader({ ...(await onDarkSite()), messages });
      const uploader = mounted.container.querySelector<HTMLElement>('[data-cl-widget="uploader"]')!;

      await waitFor(() => expect(uploader.dataset.clScheme).toBe("dark"));
      expect(uploader.style.getPropertyValue("--calmlens-theme-primary")).toBe("#ff6600");
      expect(uploader.style.getPropertyValue("--calmlens-theme-radius")).toBe("4px");
    });

    it("keeps its own look with theme null", async () => {
      mounted = binding.mountUploader({ ...(await onDarkSite()), theme: null, messages });
      const uploader = mounted.container.querySelector<HTMLElement>('[data-cl-widget="uploader"]')!;
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(uploader.dataset.clScheme).toBeUndefined();
      expect(uploader.style.getPropertyValue("--calmlens-theme-primary")).toBe("");
    });

    it("draws its site's theme in the font it's given", async () => {
      const stylesheet = "https://fonts.googleapis.com/css2?family=Lora&display=swap";
      mounted = binding.mountUploader({
        ...(await onDarkSite()),
        font: { family: "Lora", stack: '"Lora", serif', stylesheet },
        messages,
      });
      const uploader = mounted.container.querySelector<HTMLElement>('[data-cl-widget="uploader"]')!;

      await waitFor(() => expect(uploader.dataset.clScheme).toBe("dark"));
      expect(uploader.style.getPropertyValue("--calmlens-theme-font")).toBe('"Lora", serif');
      await waitFor(() =>
        expect(document.head.querySelector(`link[href="${stylesheet}"]`)).not.toBeNull(),
      );
    });

    it("shows the site's human check in the colour scheme of its theme", async () => {
      // The site asks every upload for its check.
      const api = (async (_input: RequestInfo | URL, _init?: RequestInit) =>
        Response.json(
          {
            code: "human-check/required",
            message: "check",
            details: { mode: "always", action: "upload", projectId: "proj_scheme" },
          },
          { status: 403 },
        )) as typeof fetch;
      mounted = binding.mountUploader({
        uploaderId: PRESET_ID,
        // Its own API: the page shares one check per API and uploader, and this one never ends.
        baseUrl: `https://${binding.name.replaceAll(" ", "-").toLowerCase()}.api.test/v1`,
        createClient: (options) =>
          new CalmLensAppClient({ ...options, fetch: api, uploadFetch: api, maxRetries: 0 }),
        theme: {
          colorScheme: "dark",
          light: { primary: null, surface: null },
          dark: { primary: null, surface: null },
          radius: null,
          fontFamily: null,
        },
        messages,
      });
      binding.pick(mounted, [photo()]);

      const dialog = await waitFor(() => within(document.body).getByRole("dialog"));
      const frame = within(dialog).getByTitle("Human check") as HTMLIFrameElement;
      expect(new URL(frame.src).searchParams.get("theme")).toBe("dark");
      dialog.remove();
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

const PROJECT_ID_SKIPPING = "proj_skipsHumanCheck";

/** An uploader theme whose site checks uploads with `humanCheck`. */
const themeChecking = (humanCheck: "off" | "invisible" | "always") => ({
  theme: {
    colorScheme: "auto",
    light: { primary: null, surface: null },
    dark: { primary: null, surface: null },
    radius: null,
    fontFamily: null,
  },
  font: null,
  humanCheck,
});

describe("the site's human check", () => {
  it("runs CalmLens's check once for files refused together, then uploads them with its pass", async () => {
    const PROJECT = "proj_humanCheck1";
    const uploads: { pass: string | null }[] = [];
    const exchanges: { token: string | null }[] = [];
    const api = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      const request = { headers: new Headers(init?.headers) };
      const path = new URL(url).pathname;
      if (path === `/v1/projects/${PROJECT}/human-check`) {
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
            details: { mode: "always", action: "upload", projectId: PROJECT },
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
    const attempts: RequestAttempt[] = [];
    const controller = createUploadController({
      projectId: PROJECT,
      uploaderId: PRESET_ID,
      baseUrl: "https://api.test/v1",
      multiple: true,
      createClient: (options) =>
        new CalmLensAppClient({
          ...options,
          fetch: api,
          uploadFetch: api,
          maxRetries: 0,
          onAttempt: (attempt) => attempts.push(attempt),
        }),
    });
    controller.addFiles([photo("a.png"), photo("b.png")]);

    // One check for both files, shown because the site always shows it, with a visible prompt.
    const dialog = await waitFor(() => within(document.body).getByRole("dialog"));
    const prompt = within(dialog).getByText(DEFAULT_MESSAGES.humanCheckPrompt);
    expect(prompt.hidden).toBe(false);
    const frame = within(dialog).getByTitle(DEFAULT_MESSAGES.humanCheck) as HTMLIFrameElement;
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
    // The exchange reports as its own operation, not as the upload that needed it.
    expect(
      attempts.filter((attempt) => attempt.path.endsWith("/human-check")).map((a) => a.operation),
    ).toEqual(["projects.humanCheck"]);
    expect(uploads.filter((u) => u.pass === "clhp_ok")).toHaveLength(2);
    expect(within(document.body).queryByRole("dialog")).toBeNull();
    controller.clear();
  });
});

describe("a site whose theme says it checks uploads", () => {
  for (const source of ["token", "getToken"] as const) {
    it(`uploads without the check when ${source} gives a token signed to skip it`, async () => {
      const claims = {
        v: 1,
        p: PROJECT_ID_SKIPPING,
        k: "clsk_test",
        e: 1,
        u: { u: PRESET_ID },
        h: true,
      };
      const token = `clct_${btoa(JSON.stringify(claims)).replace(/=+$/, "")}.${"0".repeat(64)}`;
      const paths: string[] = [];
      const api = (async (input: RequestInfo | URL) => {
        const path = new URL(input instanceof Request ? input.url : String(input)).pathname;
        paths.push(path);
        if (path.endsWith("/theme")) return Response.json(themeChecking("always"));
        return Response.json({
          id: "ast_1",
          upload: { status: "completed" },
          classification: { status: "completed", moderation: { decision: "allowed" } },
        });
      }) as typeof fetch;
      const controller = createUploadController({
        projectId: PROJECT_ID_SKIPPING,
        uploaderId: PRESET_ID,
        baseUrl: "https://api.test/v1",
        fetch: api,
        ...(source === "token" ? { token } : { getToken: async () => token }),
      });
      await controller.loadTheme();
      controller.addFiles([photo("a.png")]);
      await waitFor(() =>
        expect(controller.getSnapshot().items.map((item) => item.status)).toEqual(["allowed"]),
      );
      expect(paths.filter((path) => path.endsWith("/human-check"))).toEqual([]);
      expect(within(document.body).queryByRole("dialog")).toBeNull();
      controller.clear();
    });
  }

  it("runs the check as files are picked, so no upload is refused first", async () => {
    const PROJECT = "proj_checksUpFront";
    const UPLOADER = "upl_checksUpFront";
    const uploads: { pass: string | null }[] = [];
    const exchanges: string[] = [];
    const api = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      const headers = new Headers(init?.headers);
      const path = new URL(url).pathname;
      if (path === `/v1/projects/${PROJECT}/theme`)
        return Response.json(themeChecking("invisible"));
      if (path === `/v1/projects/${PROJECT}/human-check`) {
        exchanges.push(headers.get("x-turnstile-token") ?? "");
        return Response.json({ pass: "clhp_early", expiresAt: Date.now() + 600_000 });
      }
      const pass = headers.get("x-calmlens-human-pass");
      uploads.push({ pass });
      if (pass !== "clhp_early") {
        return Response.json(
          {
            code: "human-check/required",
            message: "check",
            details: { mode: "invisible", action: "upload", projectId: PROJECT },
          },
          { status: 403 },
        );
      }
      return Response.json({
        id: `ast_early_${uploads.length}`,
        upload: { status: "completed" },
        classification: { status: "completed", moderation: { decision: "allowed" } },
      });
    }) as typeof fetch;
    const controller = createUploadController({
      projectId: PROJECT,
      uploaderId: UPLOADER,
      baseUrl: "https://api.test/v1",
      multiple: true,
      createClient: (options) =>
        new CalmLensAppClient({ ...options, fetch: api, uploadFetch: api, maxRetries: 0 }),
    });
    // As the components do when they mount.
    await controller.loadTheme();
    controller.addFiles([photo("a.png"), photo("b.png")]);

    // The check starts before any upload, which waits for it.
    const frame = await waitFor(
      () => within(document.body).getByTitle("Human check") as HTMLIFrameElement,
    );
    expect(new URL(frame.src).searchParams.get("action")).toBe("upload");
    expect(new URL(frame.src).searchParams.get("appearance")).toBe("interaction-only");
    expect(uploads).toEqual([]);
    dispatchEvent(
      new MessageEvent("message", {
        data: { calmlensHumanCheck: 1, type: "token", token: "human-early" },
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
    expect(exchanges).toEqual(["human-early"]);
    expect(uploads).toEqual([{ pass: "clhp_early" }, { pass: "clhp_early" }]);
    controller.clear();
  });

  it("refetches theme and updated humanCheck mode when <calmlens-uploader> remounts while deduping concurrent in-flight requests", async () => {
    const PROJECT = "proj_remountHumanCheck";
    const UPLOADER = "upl_remountHumanCheck";
    const BASE_URL = "https://remount-check.api.test/v1";
    let serverMode: "invisible" | "always" | "off" = "invisible";
    let themeFetches = 0;
    let holdFirstTheme: (() => void) | undefined;
    const originalFetch = globalThis.fetch;
    const originalXhr = globalThis.XMLHttpRequest;
    onTestFinished(() => {
      globalThis.fetch = originalFetch;
      globalThis.XMLHttpRequest = originalXhr;
    });
    // Have createProgressFetch use globalThis.fetch instead of happy-dom's node http XHR client.
    (globalThis as { XMLHttpRequest?: typeof XMLHttpRequest }).XMLHttpRequest = undefined;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      const headers = new Headers(init?.headers);
      const path = new URL(url).pathname;
      if (path === `/v1/projects/${PROJECT}/theme`) {
        themeFetches++;
        if (themeFetches === 1) {
          await new Promise<void>((resolve) => {
            holdFirstTheme = resolve;
          });
        }
        return Response.json(themeChecking(serverMode));
      }
      if (path === `/v1/projects/${PROJECT}/human-check`) {
        return Response.json({
          pass: `clhp_${headers.get("x-turnstile-token") ?? ""}`,
          expiresAt: Date.now() + 10_000,
        });
      }
      if (path === `/v1/uploaders/${UPLOADER}/assets`) {
        return Response.json({
          id: "ast_remount",
          upload: { status: "completed" },
          classification: { status: "completed", moderation: { decision: "allowed" } },
        });
      }
      return Response.json({ code: "request/route-not-found", message: path }, { status: 404 });
    }) as typeof fetch;

    const mountUploader = () => {
      const el = document.createElement("calmlens-uploader");
      el.setAttribute("project-id", PROJECT);
      el.setAttribute("uploader-id", UPLOADER);
      el.setAttribute("base-url", BASE_URL);
      document.body.append(el);
      return el;
    };

    // Two uploaders mounting concurrently share the single in-flight theme request.
    const first = mountUploader();
    const concurrent = mountUploader();
    await waitFor(() => expect(themeFetches).toBe(1));
    holdFirstTheme!();
    await waitFor(() => expect(first.dataset.clScheme).toBe("light"));
    await waitFor(() => expect(concurrent.dataset.clScheme).toBe("light"));
    expect(themeFetches).toBe(1);

    // Mount 1 ("invisible"): picking a file starts an interaction-only human check.
    first.controller.addFiles([photo("one.png")]);
    const invisibleFrame = await waitFor(
      () => within(document.body).getByTitle("Human check") as HTMLIFrameElement,
    );
    expect(new URL(invisibleFrame.src).searchParams.get("appearance")).toBe("interaction-only");
    dispatchEvent(
      new MessageEvent("message", {
        data: { calmlensHumanCheck: 1, type: "token", token: "tok-1" },
        origin: "https://cdn.calmlens.com",
        source: invisibleFrame.contentWindow,
      }),
    );
    await waitFor(() =>
      expect(first.controller.getSnapshot().items.map((item) => item.status)).toEqual(["allowed"]),
    );
    first.remove();
    concurrent.remove();

    // Mount 2 ("always"): remounting fetches the fresh theme instead of reusing a resolved cache.
    serverMode = "always";
    const second = mountUploader();
    await waitFor(() => expect(themeFetches).toBe(2));
    await waitFor(() => expect(second.dataset.clScheme).toBe("light"));
    second.controller.addFiles([photo("two.png")]);
    const alwaysFrame = await waitFor(
      () => within(document.body).getByTitle("Human check") as HTMLIFrameElement,
    );
    expect(new URL(alwaysFrame.src).searchParams.get("appearance")).toBe("always");
    dispatchEvent(
      new MessageEvent("message", {
        data: { calmlensHumanCheck: 1, type: "token", token: "tok-2" },
        origin: "https://cdn.calmlens.com",
        source: alwaysFrame.contentWindow,
      }),
    );
    await waitFor(() =>
      expect(second.controller.getSnapshot().items.map((item) => item.status)).toEqual(["allowed"]),
    );
    second.remove();

    // Mount 3 ("off"): remounting picks up "off" and uploads without opening a human check frame.
    serverMode = "off";
    const third = mountUploader();
    await waitFor(() => expect(themeFetches).toBe(3));
    await waitFor(() => expect(third.dataset.clScheme).toBe("light"));
    third.controller.addFiles([photo("three.png")]);
    await waitFor(() =>
      expect(third.controller.getSnapshot().items.map((item) => item.status)).toEqual(["allowed"]),
    );
    expect(within(document.body).queryByTitle("Human check")).toBeNull();
    third.remove();
  });
});

describe("a human check that can't finish", () => {
  it("fails the upload with the human check's refusal, which the uploader explains", async () => {
    const api = (async (_input: RequestInfo | URL, _init?: RequestInit) =>
      Response.json(
        {
          code: "human-check/required",
          message: "check",
          details: { mode: "invisible", action: "upload", projectId: "proj_failingCheck" },
        },
        { status: 403 },
      )) as typeof fetch;
    const controller = createUploadController({
      projectId: "proj_failingCheck",
      uploaderId: PRESET_ID,
      // Its own API: the page shares one check per API and uploader.
      baseUrl: "https://failing-check.api.test/v1",
      createClient: (options) =>
        new CalmLensAppClient({ ...options, fetch: api, uploadFetch: api, maxRetries: 0 }),
    });
    controller.addFiles([photo()]);
    const frame = await waitFor(
      () => within(document.body).getByTitle("Human check") as HTMLIFrameElement,
    );
    // Invisible check hides the explanatory prompt and omits dialog role until interaction is requested.
    const dialog = frame.closest<HTMLElement>('[data-cl-widget="human-check"]')!;
    expect(dialog.getAttribute("role")).toBeNull();
    expect(within(dialog).getByText(DEFAULT_MESSAGES.humanCheckPrompt).hidden).toBe(true);
    dispatchEvent(
      new MessageEvent("message", {
        data: { calmlensHumanCheck: 1, type: "interactive" },
        origin: "https://cdn.calmlens.com",
        source: frame.contentWindow,
      }),
    );
    expect(dialog.getAttribute("role")).toBe("dialog");
    expect(within(dialog).getByText(DEFAULT_MESSAGES.humanCheckPrompt).hidden).toBe(false);
    dispatchEvent(
      new MessageEvent("message", {
        data: { calmlensHumanCheck: 1, type: "error" },
        origin: "https://cdn.calmlens.com",
        source: frame.contentWindow,
      }),
    );

    await waitFor(() =>
      expect(
        controller.getSnapshot().items.map(({ stage, errorCode }) => ({ stage, errorCode })),
      ).toEqual([{ stage: "failed", errorCode: "human-check/required" }]),
    );
    expect(within(document.body).queryByTitle("Human check")).toBeNull();
    controller.clear();
  });

  it("mounts Turnstile only once when the pre-warmed frame is blocked by CSP or times out", async () => {
    jest.useFakeTimers();
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    onTestFinished(() => {
      jest.useRealTimers();
      warn.mockRestore();
    });
    let mountedFrames = 0;
    let assetRequests = 0;
    const originalCreateElement = document.createElement.bind(document);
    const createSpy = spyOn(document, "createElement").mockImplementation(((
      tagName: string,
      options?: ElementCreationOptions,
    ) => {
      const el = originalCreateElement(tagName, options);
      if (tagName.toLowerCase() === "iframe") mountedFrames += 1;
      return el;
    }) as typeof document.createElement);
    onTestFinished(() => createSpy.mockRestore());

    const api = (async (input: RequestInfo | URL) => {
      const path = new URL(typeof input === "string" ? input : input.toString()).pathname;
      if (path.endsWith("/theme")) {
        return Response.json({
          projectId: "proj_cspBlocked",
          theme: {},
          font: null,
          humanCheck: "invisible",
        });
      }
      assetRequests += 1;
      return Response.json(
        {
          code: "human-check/required",
          message: "check",
          details: { mode: "invisible", action: "upload", projectId: "proj_cspBlocked" },
        },
        { status: 403 },
      );
    }) as typeof fetch;

    const controller = createUploadController({
      uploaderId: PRESET_ID,
      baseUrl: "https://csp-blocked.api.test/v1",
      createClient: (options) =>
        new CalmLensAppClient({ ...options, fetch: api, uploadFetch: api, maxRetries: 0 }),
    });
    await controller.loadTheme();
    controller.addFiles([photo()]);
    await Promise.resolve();

    expect(mountedFrames).toBe(1);
    jest.advanceTimersByTime(10_500);
    await waitFor(() =>
      expect(
        controller.getSnapshot().items.map(({ stage, errorCode }) => ({ stage, errorCode })),
      ).toEqual([{ stage: "failed", errorCode: "human-check/required" }]),
    );
    expect(mountedFrames).toBe(1);
    expect(assetRequests).toBe(0);
    controller.clear();
  });
});

describe("an uploader that refuses the page's origin", () => {
  it("fails the upload with a message for visitors and names the origin in the console", async () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    onTestFinished(() => warn.mockRestore());
    const api = (async (_input: RequestInfo | URL, _init?: RequestInit) =>
      Response.json(
        { code: "uploader/origin-not-allowed", message: "origin" },
        { status: 403 },
      )) as typeof fetch;
    const controller = createUploadController({
      uploaderId: PRESET_ID,
      baseUrl: "https://refusing-origin.api.test/v1",
      createClient: (options) =>
        new CalmLensAppClient({ ...options, fetch: api, uploadFetch: api, maxRetries: 0 }),
    });
    controller.addFiles([photo()]);

    await waitFor(() =>
      expect(
        controller.getSnapshot().items.map(({ stage, errorCode }) => ({ stage, errorCode })),
      ).toEqual([{ stage: "failed", errorCode: "uploader/origin-not-allowed" }]),
    );
    expect(
      getUploadItemMessage(controller.getSnapshot().items[0]!, {
        ...DEFAULT_MESSAGES,
        ...messages,
      }),
    ).toBe("msg:origin-not-allowed");
    expect(warn.mock.calls.map(([text]) => String(text).includes(location.origin))).toEqual([true]);
    controller.clear();
  });
});

describe("the human check's deadline", () => {
  const start = () => {
    const check = renderHumanCheck({ theme: "light", title: "Check" });
    document.body.append(check.frame);
    const message = (data: object) =>
      dispatchEvent(
        new MessageEvent("message", {
          data: { calmlensHumanCheck: 1, ...data },
          origin: "https://cdn.calmlens.com",
          source: check.frame.contentWindow,
        }),
      );
    return { check, message };
  };
  afterEach(() => {
    jest.useRealTimers();
  });

  it("gives up on a check that never answers", async () => {
    jest.useFakeTimers();
    const { check, message } = start();
    const token = check.token();
    message({ type: "ready" });
    jest.advanceTimersByTime(10_000);
    let settled = false;
    token
      .catch(() => undefined)
      .finally(() => {
        settled = true;
      });
    await Promise.resolve();
    expect(settled).toBe(false);
    jest.advanceTimersByTime(6_000);
    await expect(token).rejects.toMatchObject({ code: "turnstile/failed" });
    check.remove();
  });

  it("fails fast, with a hint in the console, when the frame never loads", async () => {
    jest.useFakeTimers();
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    onTestFinished(() => warn.mockRestore());
    const { check } = start();
    const token = check.token();
    jest.advanceTimersByTime(10_500);
    await expect(token).rejects.toMatchObject({ code: "turnstile/failed" });
    expect(String(warn.mock.calls[0]?.[0])).toContain("frame-src https://cdn.calmlens.com");
    check.remove();
  });

  it("waits for a visitor answering the challenge past that deadline", async () => {
    jest.useFakeTimers();
    const { check, message } = start();
    const token = check.token();
    message({ type: "ready" });
    jest.advanceTimersByTime(10_000);
    message({ type: "interactive" });
    jest.advanceTimersByTime(60_000);
    message({ type: "token", token: "human-ok" });
    expect(await token).toBe("human-ok");
    check.remove();
  });
});

describe("where the uploader's human check shows", () => {
  const view = { width: 1200, height: 800 };

  it("shows just below the uploader, lined up with it", () => {
    expect(humanCheckPosition({ top: 100, bottom: 300, left: 40, right: 640 }, view)).toEqual({
      top: 308,
      left: 40,
    });
  });

  it("shows above an uploader at the bottom of the window", () => {
    expect(humanCheckPosition({ top: 500, bottom: 790, left: 40, right: 640 }, view)).toEqual({
      top: 500 - 8 - 65,
      left: 40,
    });
  });

  it("stays in the window when the uploader is at its edge", () => {
    expect(humanCheckPosition({ top: 100, bottom: 300, left: 1100, right: 1400 }, view).left).toBe(
      900,
    );
  });

  it("shows at the bottom of the window without an uploader", () => {
    expect(humanCheckPosition(undefined, view)).toEqual({ top: 800 - 65 - 16, left: 450 });
  });
});

describe("<calmlens-uploader> human-check status message", () => {
  it("shows a human-check message and indeterminate progress instead of Uploading 0%", async () => {
    const PROJECT = "proj_uploaderHumanStatus";
    const UPLOADER = "upl_uploaderHumanStatus";
    const BASE_URL = "https://uploader-human-status.api.test/v1";
    const originalFetch = globalThis.fetch;
    const originalXhr = globalThis.XMLHttpRequest;
    onTestFinished(() => {
      globalThis.fetch = originalFetch;
      globalThis.XMLHttpRequest = originalXhr;
    });
    (globalThis as { XMLHttpRequest?: typeof XMLHttpRequest }).XMLHttpRequest = undefined;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const path = new URL(input instanceof Request ? input.url : String(input)).pathname;
      if (path === `/v1/projects/${PROJECT}/theme`) {
        return Response.json(themeChecking("invisible"));
      }
      if (path === `/v1/projects/${PROJECT}/human-check`) {
        return Response.json({ pass: "clhp_ok", expiresAt: Date.now() + 60_000 });
      }
      return Response.json({
        id: "ast_human_status",
        upload: { status: "completed" },
        classification: { status: "completed", moderation: { decision: "allowed" } },
      });
    }) as typeof fetch;

    const el = document.createElement("calmlens-uploader");
    el.setAttribute("project-id", PROJECT);
    el.setAttribute("uploader-id", UPLOADER);
    el.setAttribute("base-url", BASE_URL);
    document.body.append(el);
    onTestFinished(() => el.remove());

    await waitFor(() => expect(el.dataset.clScheme).toBe("light"));
    el.controller.addFiles([photo("check.png")]);

    const frame = await waitFor(
      () => within(document.body).getByTitle("Human check") as HTMLIFrameElement,
    );
    const status = el.querySelector('[data-cl-part="upload-message"]')!;
    const progress = el.querySelector<HTMLProgressElement>('[data-cl-part="upload-progress"]')!;
    expect(status.textContent).toBe(DEFAULT_MESSAGES.humanCheckWaiting);
    expect(progress.hasAttribute("value")).toBe(false);

    // Escalating to interactive switches the row message to the interactive prompt.
    dispatchEvent(
      new MessageEvent("message", {
        data: { calmlensHumanCheck: 1, type: "interactive" },
        origin: "https://cdn.calmlens.com",
        source: frame.contentWindow,
      }),
    );
    expect(status.textContent).toBe(DEFAULT_MESSAGES.humanCheckPrompt);
    expect(progress.hasAttribute("value")).toBe(false);

    dispatchEvent(
      new MessageEvent("message", {
        data: { calmlensHumanCheck: 1, type: "token", token: "ok" },
        origin: "https://cdn.calmlens.com",
        source: frame.contentWindow,
      }),
    );
    await waitFor(() => expect(el.controller.getSnapshot().items[0]?.stage).toBe("complete"));
  });
});
