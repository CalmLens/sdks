// The options every UI library takes for how a component looks and behaves: each does the same in
// all of them, on the component or from the library's provider.
import { afterEach, describe, expect, it, spyOn } from "bun:test";
import { waitFor, within } from "@testing-library/dom";
import CalmLensAppClient from "../src/client/CalmLensAppClient";
import type { AssetProps, CalmLensLocale } from "../src/ui";
import { DEFAULT_MESSAGES } from "../src/ui/Messages";
import { DEFAULT_PAGE_STRIP_MESSAGES } from "../src/ui/pages/Messages";
import { DEFAULT_PHOTO_EDITOR_MESSAGES } from "../src/ui/photos/Messages";
import { DEFAULT_REVIEW_QUEUE_MESSAGES } from "../src/ui/queue/Messages";
import { DEFAULT_REPORT_MESSAGES } from "../src/ui/report/Messages";
import { DEFAULT_VIEWER_MESSAGES } from "../src/ui/viewers/ViewerMessages";
import { BINDINGS, type Mounted } from "./bindings";
import { MEDIA_BINDINGS } from "./media-bindings";
import { VIEWER_BINDINGS } from "./viewer-bindings";
import { WIDGET_BINDINGS, type WidgetName } from "./widget-mount";

const ASSET = "https://cdn.calmlens.com/v1/assets/proj_1/ast_1";

/** Names each message after its key, so tests tell this language from the default one. */
const translated = <T extends object>(messages: T): T =>
  Object.fromEntries(Object.keys(messages).map((key) => [key, `he:${key}`])) as T;

const he: CalmLensLocale = {
  code: "he",
  dir: "rtl",
  uploader: translated(DEFAULT_MESSAGES),
  pages: translated(DEFAULT_PAGE_STRIP_MESSAGES),
  photos: translated(DEFAULT_PHOTO_EDITOR_MESSAGES),
  queue: translated(DEFAULT_REVIEW_QUEUE_MESSAGES),
  report: translated(DEFAULT_REPORT_MESSAGES),
  viewer: translated(DEFAULT_VIEWER_MESSAGES),
};

const photo = (name = "photo.png") => new File([new Uint8Array(3)], name, { type: "image/png" });

let mounted: Pick<Mounted, "container" | "unmount"> | undefined;
let restore: (() => void)[] = [];
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  for (const undo of restore) undo();
  restore = [];
});

/** Gives images a size and canvases a file, which happy-dom has neither of. */
const stubImages = (width: number, height: number) => {
  const canvas = { width: 0, height: 0 };
  const image = HTMLImageElement.prototype;
  const spies = [
    spyOn(image, "decode").mockResolvedValue(undefined),
    spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
      () => ({ drawImage: () => {} }) as never,
    ),
    spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (
      this: HTMLCanvasElement,
      done,
      type,
    ) {
      Object.assign(canvas, { width: this.width, height: this.height });
      done(new Blob(["drawn"], { type }));
    }),
  ];
  for (const spy of spies) restore.push(() => spy.mockRestore());
  for (const [name, value] of [
    ["naturalWidth", width],
    ["naturalHeight", height],
  ] as const) {
    const original = Object.getOwnPropertyDescriptor(image, name);
    Object.defineProperty(image, name, { configurable: true, get: () => value });
    restore.push(() => {
      if (original) Object.defineProperty(image, name, original);
      else Reflect.deleteProperty(image, name);
    });
  }
  return canvas;
};

const allowed = async () => ({ assetId: "asset_1", status: "allowed" as const });
const root = (name: string) =>
  mounted!.container.querySelector<HTMLElement>(`[data-cl-widget="${name}"]`)!;
const part = (name: string) =>
  mounted!.container.querySelector<HTMLElement>(`[data-cl-part="${name}"]`);

for (const binding of BINDINGS) {
  describe(`${binding.name} uploader options`, () => {
    it("opens in a dialog from its button, uploads there and closes", async () => {
      mounted = binding.mountUploader({
        modal: true,
        triggerLabel: "Add photos",
        locale: he,
        upload: allowed,
      });
      const view = within(mounted.container);
      expect(view.queryByRole("dialog")).toBeNull();
      view.getByRole("button", { name: "Add photos" }).click();
      const dialog = await view.findByRole("dialog", { name: "Add photos" });

      binding.pick(mounted, [photo()]);
      await waitFor(() =>
        expect(within(dialog).getByRole("status").textContent).toBe("he:allowed"),
      );
      expect((dialog as HTMLDialogElement).open).toBe(true);
      within(dialog).getByRole("button", { name: "he:cropCancel" }).click();
      await waitFor(() => expect((dialog as HTMLDialogElement).open).toBe(false));
    });

    it("shows the crop step in the open dialog", async () => {
      stubImages(400, 200);
      const sent: File[] = [];
      mounted = binding.mountUploader({
        modal: true,
        triggerLabel: "Add photos",
        crop: true,
        locale: he,
        upload: (file) => {
          sent.push(file as File);
          return allowed();
        },
      });
      const view = within(mounted.container);
      view.getByRole("button", { name: "Add photos" }).click();
      const dialog = await view.findByRole("dialog", { name: "Add photos" });
      binding.pick(mounted, [photo()]);
      await within(dialog).findByRole("group", { name: "he:cropArea" });
      within(dialog).getByRole("button", { name: "he:cropConfirm" }).click();
      await waitFor(() => expect(sent).toHaveLength(1));
      expect((dialog as HTMLDialogElement).open).toBe(true);
    });

    it("shows the human check in the open dialog", async () => {
      const api = (async () =>
        Response.json(
          {
            code: "human-check/required",
            message: "check",
            details: { mode: "always", action: "upload", projectId: "proj_modal" },
          },
          { status: 403 },
        )) as unknown as typeof fetch;
      mounted = binding.mountUploader({
        modal: true,
        triggerLabel: "Add photos",
        uploaderId: "upl_4Lk8Qw2Xm9Rt5Vb3Nc7P",
        // Its own API: the page shares one check per API and uploader, and this one never ends.
        baseUrl: `https://${binding.name.replaceAll(" ", "-").toLowerCase()}.modal.test/v1`,
        createClient: (options) =>
          new CalmLensAppClient({ ...options, fetch: api, uploadFetch: api, maxRetries: 0 }),
      });
      const view = within(mounted.container);
      view.getByRole("button", { name: "Add photos" }).click();
      const dialog = await view.findByRole("dialog", { name: "Add photos" });
      binding.pick(mounted, [photo()]);
      const frame = await within(dialog).findByTitle(DEFAULT_MESSAGES.humanCheck);
      expect(frame.tagName).toBe("IFRAME");
    });

    it("makes a large image smaller before it sends it", async () => {
      const canvas = stubImages(4000, 2000);
      // Drawn as in a browser without these, so the size can be read from the canvas above.
      for (const name of ["createImageBitmap", "OffscreenCanvas"] as const) {
        const original = Object.getOwnPropertyDescriptor(globalThis, name);
        Object.defineProperty(globalThis, name, { configurable: true, value: undefined });
        restore.push(() => {
          if (original) Object.defineProperty(globalThis, name, original);
          else Reflect.deleteProperty(globalThis, name);
        });
      }
      const sent: File[] = [];
      mounted = binding.mountUploader({
        resize: { maxWidth: 1000, format: "image/webp" },
        upload: (file) => {
          sent.push(file as File);
          return allowed();
        },
      });
      binding.pick(mounted, [photo()]);
      await waitFor(() => expect(sent).toHaveLength(1));
      expect(canvas).toEqual({ width: 1000, height: 500 });
      expect(sent[0]!.type).toBe("image/webp");
    });

    it("gives its client how unfinished uploads are kept", async () => {
      const resumable = { keyPrefix: "mine:" };
      for (const value of [resumable, false] as const) {
        const given: unknown[] = [];
        mounted = binding.mountUploader({
          uploaderId: "upl_4Lk8Qw2Xm9Rt5Vb3Nc7P",
          resumable: value,
          createClient: (options) => {
            given.push(options.resumable);
            throw new Error("No client");
          },
        });
        binding.pick(mounted, [photo()]);
        await waitFor(() => expect(given).toContainEqual(value));
        mounted.unmount();
        mounted = undefined;
      }
    });

    it("takes a language and classes, which stay as files are added", async () => {
      mounted = binding.mountUploader({
        locale: he,
        classNames: {
          root: "mine",
          "upload-message": "my-status",
          "dropzone-actions": "my-actions",
        },
        upload: allowed,
      });
      const uploader = root("uploader");
      expect(uploader.getAttribute("lang")).toBe("he");
      expect(uploader.getAttribute("dir")).toBe("rtl");
      expect(uploader.classList.contains("mine")).toBe(true);
      await waitFor(() =>
        expect(part("dropzone-actions")!.classList.contains("my-actions")).toBe(true),
      );
      within(mounted.container).getByRole("button", { name: "he:chooseFile" });

      binding.pick(mounted, [photo()]);
      await waitFor(() => {
        const status = within(mounted!.container).getByRole("status");
        expect(status.textContent).toBe("he:allowed");
        expect(mounted!.container.querySelector(".my-status")).not.toBeNull();
      });
      expect(uploader.classList.contains("mine")).toBe(true);
    });

    it.skipIf(!binding.mountProvidedUploader)(
      "takes the provider's language and classes, beneath its own",
      async () => {
        mounted = binding.mountProvidedUploader!(
          { locale: he, classNames: { root: "theirs" } },
          { classNames: { root: "mine" }, upload: allowed },
        );
        within(mounted.container).getByRole("button", { name: "he:chooseFile" });
        const uploader = root("uploader");
        await waitFor(() => expect(uploader.getAttribute("lang")).toBe("he"));
        expect([...uploader.classList]).toEqual(expect.arrayContaining(["theirs", "mine"]));
      },
    );
  });

  it(`${binding.name} asset takes a language and classes`, async () => {
    const info = {
      type: "image",
      externalUrl: null,
      availability: "age-restricted",
      content: { format: null, hls: null, preview: null, rendered: null },
    } as unknown as AssetProps["info"];
    mounted = binding.mountAsset({
      src: ASSET,
      info,
      locale: he,
      classNames: { root: "mine", "asset-notice": "my-notice" },
      onAgeConfirmRequest: () => {},
    });
    const asset = root("asset");
    await waitFor(() => expect(asset.getAttribute("lang")).toBe("he"));
    expect(asset.getAttribute("dir")).toBe("rtl");
    expect(asset.classList.contains("mine")).toBe(true);
    expect(asset.textContent).toContain("he:sensitiveTitle");
  });
}

for (const binding of MEDIA_BINDINGS) {
  describe(`${binding.name} media options`, () => {
    it("plays a video with CalmLens's controls, in its language and with its shortcuts", async () => {
      const play = spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
      restore.push(() => play.mockRestore());
      mounted = binding.mount("video", {
        src: ASSET,
        controls: "custom",
        locale: he,
        classNames: { "video-play": "my-play" },
      });
      const button = await within(mounted.container).findByRole("button", { name: "he:play" });
      const video = mounted.container.querySelector("video")!;
      expect(video.controls).toBe(false);
      expect(button.classList.contains("my-play")).toBe(true);
      button.click();
      expect(play).toHaveBeenCalledTimes(1);
      const frame = part("video-frame")!;
      frame.dispatchEvent(new KeyboardEvent("keydown", { key: "k", bubbles: true }));
      expect(play).toHaveBeenCalledTimes(2);
      for (const name of ["locale", "classnames", "thumbnails", "keyboardshortcuts", "icons"]) {
        expect(video.hasAttribute(name)).toBe(false);
      }
    });

    it("leaves the keyboard alone with keyboardShortcuts false", async () => {
      const play = spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
      restore.push(() => play.mockRestore());
      mounted = binding.mount("video", {
        src: ASSET,
        controls: "custom",
        keyboardShortcuts: false,
        locale: he,
      });
      await within(mounted.container).findByRole("button", { name: "he:play" });
      part("video-frame")!.dispatchEvent(new KeyboardEvent("keydown", { key: "k", bubbles: true }));
      expect(play).not.toHaveBeenCalled();
    });

    it("names an audio player's waveform and captions in its language", async () => {
      mounted = binding.mount("audio", { src: ASSET, peaks: [0.2, 0.8], locale: he });
      await within(mounted.container).findByRole("slider", { name: "he:audioPosition" });
      expect(mounted.container.querySelector("track")!.label).toBe("he:captions");
    });

    it("shows the media picker in its language, with its classes", async () => {
      mounted = binding.mount("picker", {
        projectId: "proj_1",
        token: "clct_x",
        fetch: (async () => Response.json({ items: [], nextCursor: null })) as never,
        locale: he,
        classNames: { root: "mine" },
      });
      const picker = root("picker");
      await waitFor(() => expect(picker.getAttribute("lang")).toBe("he"));
      expect(picker.outerHTML).toContain("he:");
      expect(picker.classList.contains("mine")).toBe(true);
    });
  });
}

const WIDGETS: [WidgetName, Record<string, unknown>][] = [
  ["CalmLensPhotoEditor", { photos: [], onReorder: () => {} }],
  ["CalmLensReportDialog", { open: true }],
  ["CalmLensReviewQueue", { load: async () => ({ items: [] }), onDecide: () => {} }],
  ["CalmLensPageStrip", {}],
  ["CalmLensWaveform", { peaks: [0.2, 0.8], duration: 10 }],
  ["CalmLensFilmstrip", { src: ASSET, duration: 10 }],
];
for (const { name, mount } of WIDGET_BINDINGS) {
  it.each(WIDGETS)(
    `${name} shows %s in its language, with its classes`,
    async (widget, options) => {
      mounted = await mount(widget, { ...options, locale: he, classNames: { root: "mine" } });
      await waitFor(() => {
        const drawn = mounted!.container.querySelector('[lang="he"][dir="rtl"]');
        expect(drawn?.outerHTML ?? "").toContain("he:");
        expect(drawn?.classList.contains("mine")).toBe(true);
      });
    },
  );
}

describe.each(VIEWER_BINDINGS)("$name asset viewers", (binding) => {
  it.each(["text", "document", "spreadsheet"] as const)(
    "shows a %s in its language, with its classes",
    async (kind) => {
      mounted = binding.mount(kind, {
        src: ASSET,
        asset: { id: "ast_1", projectId: "proj_1", type: "plaintext-document" },
        // Still loading, which every kind says in words.
        ...(kind === "document" ? {} : { getText: () => new Promise<string>(() => {}) }),
        locale: he,
        classNames: { root: "mine" },
      });
      await waitFor(() => {
        const viewer = root("viewer");
        expect(viewer.getAttribute("lang")).toBe("he");
        expect(viewer.getAttribute("dir")).toBe("rtl");
        expect(viewer.classList.contains("mine")).toBe(true);
        expect(viewer.textContent).toContain("he:");
      });
    },
  );
});
