import { afterEach, beforeEach, describe, expect, it, mock, onTestFinished, spyOn } from "bun:test";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { flushSync as flushSvelte, mount as mountSvelte, unmount as unmountSvelte } from "svelte";
import { CalmLensImage } from "../src/react";
import { CalmLensImage as SvelteCalmLensImage } from "../src/svelte/index.js";
import { createMediaPicker, enableHls, type PickedAsset, type PickerPage } from "../src/ui";
import { mountImage } from "../src/ui/ImageWidget";
import { MEDIA_BINDINGS, type Mounted } from "./media-bindings";
import { uploadImage } from "./uploaded-image";

const ASSET = "https://cdn.calmlens.com/v1/assets/proj_1/ast_1";
const PROJECT = "proj_7Hq2Lm4Np8Rs";

// Messages named after their keys, so the tests check which message shows without pinning copy.
const messages = {
  pickerSearch: "msg:search",
  pickerFile: "msg:file",
  pickerFiles: "msg:files",
  pickerFolders: "msg:folders",
  pickerAllFiles: "msg:all-files",
  pickerSelect: "msg:select",
  pickerCancel: "msg:cancel",
  pickerLoadMore: "msg:load-more",
  pickerEmpty: "msg:empty",
  pickerFailed: "msg:failed",
  "client-token/invalid": "msg:token-invalid",
  retry: "msg:retry",
};

let mounted: Mounted | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

/** An asset as GET /projects/:projectId/assets returns it for a `clct_…` token. */
const asset = (id: string, folderId: string | null = null): PickedAsset => ({
  id,
  name: `${id}.jpg`,
  mimeType: "image/jpeg",
  kind: "image",
  size: 1000,
  width: 640,
  height: 480,
  folderId,
  createdAt: 1_764_547_200_000,
  visibility: "public",
  url: `https://cdn.calmlens.com/v1/assets/proj_1/${id}/rendered`,
  previewUrl: `https://cdn.calmlens.com/v1/assets/proj_1/${id}/preview`,
  altText: `Photo ${id}`,
});

/** Mocks `/assets`, `/folders`, and `/assets/search` from `pages`, keyed by cursor, search query, or folderId. */
const fakeApi = (
  pages: Record<string, PickerPage>,
  refuse?: (token: string) => string | undefined,
) => {
  const requests: { url: URL; authorization: string | null }[] = [];
  const fetch = mock(async (url: string, init: RequestInit) => {
    const parsed = new URL(url);
    const authorization = new Headers(init.headers).get("authorization");
    requests.push({ url: parsed, authorization });
    const code = refuse?.(authorization?.replace("Bearer ", "") ?? "");
    if (code) return Response.json({ code, message: code }, { status: 401 });
    if (parsed.pathname.endsWith("/folders")) {
      const key = parsed.searchParams.get("parentId") ?? "null";
      const page = pages[key];
      return Response.json({
        items: page?.folders ?? [],
        hasMore: false,
        nextCursor: null,
        ancestors: [],
      });
    }
    if (parsed.pathname.endsWith("/assets/search")) {
      const key = parsed.searchParams.get("query") ?? "";
      const page = pages[key] ?? { items: [], folders: [], nextCursor: null };
      return Response.json({
        items: page.items.map((item) => ({ asset: item, score: 1, matchedFields: [] })),
        nextCursor: page.nextCursor,
      });
    }
    const key = parsed.searchParams.get("cursor") ?? parsed.searchParams.get("folderId") ?? "null";
    const page = pages[key] ?? { items: [], folders: [], nextCursor: null };
    return Response.json({
      items: page.items,
      hasMore: Boolean(page.nextCursor),
      nextCursor: page.nextCursor,
    });
  });
  return {
    fetch,
    requests,
    assetRequests: () => requests.filter((r) => r.url.pathname.endsWith("/assets")),
  };
};

const TOP: PickerPage = {
  items: [asset("ast_a"), asset("ast_b"), asset("ast_c")],
  folders: [{ id: "fldr_products", name: "products" }],
  nextCursor: null,
};

describe("mountImage", () => {
  it("shows the asset in an image already on the page, once it has been moderated", async () => {
    const original = globalThis.fetch;
    const answers = [{ moderationPending: true }, { moderationPending: false }];
    const asked: string[] = [];
    globalThis.fetch = (async (url: string) => {
      asked.push(String(url));
      return Response.json(answers.shift());
    }) as unknown as typeof fetch;
    onTestFinished(() => {
      globalThis.fetch = original;
    });
    const image = document.createElement("img");
    image.className = "portrait";
    const loaded = mock();
    const failed = mock();
    const attached = mountImage(image, {
      src: ASSET,
      alt: "A cat",
      onLoad: loaded,
      onError: failed,
    });
    onTestFinished(() => attached.destroy());
    const src = image.getAttribute("src")!;
    expect(image.className).toBe("portrait");
    expect(image.getAttribute("srcset")).toContain("640w");

    fireEvent.error(image);
    expect(failed).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(image.getAttribute("src")).toStartWith("data:image/gif"));
    fireEvent.load(image);
    expect(loaded).not.toHaveBeenCalled();
    await waitFor(() => expect(image.getAttribute("src")).toBe(src), { timeout: 3000 });
    fireEvent.load(image);
    expect(loaded).toHaveBeenCalledTimes(1);

    // Another image takes its place, and nothing is asked once it is let go
    const other = ASSET.replace("ast_1", "ast_2");
    attached.update({ src: other, alt: "" });
    expect(image.getAttribute("src")).toStartWith(other);
    attached.destroy();
    fireEvent.error(image);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(asked.every((url) => url === `${ASSET}/info`)).toBe(true);
  }, 10_000);
});

describe.each(MEDIA_BINDINGS)("CalmLensImage ($name)", (binding) => {
  it("offers each built-in lens width through the CDN in srcset, largest as src, lazily", () => {
    mounted = binding.mount("image", { src: ASSET, alt: "A cat", widths: [768, 640] });
    const image = within(mounted.container).getByRole("img", { name: "A cat" });
    expect(image.getAttribute("srcset")).toBe(
      `${ASSET}/rendered/@sm 640w, ${ASSET}/rendered/@md 768w`,
    );
    expect(image.getAttribute("src")).toBe(`${ASSET}/rendered/@md`);
    expect(image.getAttribute("sizes")).toBe("auto, 100vw");
    expect(image.getAttribute("loading")).toBe("lazy");
  });

  it("offers the image's own width without resizing it, never a larger width", () => {
    mounted = binding.mount("image", { src: ASSET, alt: "", width: 800, height: 600 });
    const image = mounted.container.querySelector("img")!;
    // Built-in lenses cover the smaller steps; the full-size image carries no width so it stays unsigned.
    expect(image.getAttribute("srcset")).toBe(
      `${ASSET}/rendered/@sm 640w, ${ASSET}/rendered/@md 768w, ${ASSET}/rendered 800w`,
    );
    expect(image.getAttribute("src")).toBe(`${ASSET}/rendered`);
    expect(image.getAttribute("width")).toBe("800");
    expect(image.getAttribute("height")).toBe("600");
  });

  it("loads an eager image at once, at the viewport's width", () => {
    mounted = binding.mount("image", { src: ASSET, alt: "", eager: true, fetchPriority: "high" });
    const image = mounted.container.querySelector("img")!;
    expect(image.hasAttribute("loading")).toBe(false);
    expect(image.getAttribute("sizes")).toBe("100vw");
    expect(image.getAttribute("fetchpriority")).toBe("high");
  });

  describe("while its asset is being moderated", () => {
    const THUMBHASH = "1QcSHQRnh493V4dIh4eXh1h4kJUI";
    /** Answers `/info` with each of these in turn, then the last. */
    const answerInfo = (answers: (object | 403)[]) => {
      const original = globalThis.fetch;
      const asked: string[] = [];
      globalThis.fetch = (async (url: string) => {
        asked.push(String(url));
        const answer = answers.length > 1 ? answers.shift()! : answers[0]!;
        return answer === 403
          ? Response.json({ code: "asset/not-available" }, { status: 403 })
          : Response.json(answer);
      }) as unknown as typeof fetch;
      onTestFinished(() => {
        globalThis.fetch = original;
      });
      return asked;
    };
    const pending = (thumbhash?: string) => ({
      moderationPending: true,
      content: { width: 640, height: 480, preview: { thumbhash } },
    });
    const src = `${ASSET}/rendered/@2xl`;

    it("keeps the blur, then shows the image once it's allowed", async () => {
      const asked = answerInfo([pending(), pending(THUMBHASH), { moderationPending: false }]);
      mounted = binding.mount("image", { src: ASSET, alt: "A cat" });
      const image = mounted.container.querySelector("img")!;
      const srcset = image.getAttribute("srcset");
      fireEvent.error(image);

      await waitFor(() => expect(image.getAttribute("src")).toStartWith("data:image/gif"));
      expect(image.getAttribute("width")).toBe("640");
      await waitFor(() => expect(image.getAttribute("src")).toBe(`${ASSET}/placeholder`), {
        timeout: 3000,
      });
      expect(image.hasAttribute("srcset")).toBe(false);
      // The placeholder loading isn't the image loading
      fireEvent.load(image);
      expect(image.hasAttribute("data-cl-loaded")).toBe(false);

      await waitFor(() => expect(image.getAttribute("src")).toBe(src), { timeout: 4000 });
      expect(image.getAttribute("srcset")).toBe(srcset);
      expect(image.hasAttribute("width")).toBe(false);
      fireEvent.load(image);
      await waitFor(() => expect(image.hasAttribute("data-cl-loaded")).toBe(true));
      expect(new Set(asked)).toEqual(new Set([`${ASSET}/info`]));
    }, 10_000);

    it("stops waiting for one that is refused, or that failed for another reason", async () => {
      const asked = answerInfo([pending(THUMBHASH), 403]);
      mounted = binding.mount("image", { src: ASSET, alt: "" });
      const image = mounted.container.querySelector("img")!;
      fireEvent.error(image);
      await waitFor(() => expect(image.getAttribute("src")).toBe(`${ASSET}/placeholder`));
      await waitFor(() => expect(image.getAttribute("src")).toBe(src), { timeout: 3000 });

      fireEvent.error(image);
      await waitFor(() => expect(asked).toHaveLength(3));
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(image.getAttribute("src")).toBe(src);
    }, 10_000);

    describe("on the page that uploaded it", () => {
      it("shows the file, even if the upload finishes after the image is there, then the asset", async () => {
        const { url, upload } = await uploadImage(640, 480);
        const answers: object[] = [pending()];
        answerInfo(answers as never);
        mounted = binding.mount("image", { src: url, alt: "A cat" });
        const image = mounted.container.querySelector("img")!;
        fireEvent.error(image);
        await waitFor(() => expect(image.getAttribute("src")).toStartWith("data:image/gif"));

        upload();
        await waitFor(() => expect(image.getAttribute("src")).toStartWith("blob:"), {
          timeout: 500,
        });
        // Nothing shows behind the file, but it isn't the asset
        expect(image.hasAttribute("data-cl-loaded")).toBe(true);

        answers[0] = { moderationPending: false, availability: "available" };
        await waitFor(() => expect(image.getAttribute("src")).toBe(`${url}/rendered/@2xl`), {
          timeout: 4000,
        });
      }, 10_000);

      it("never asks the CDN for the image before it is ready, nor lets the file go until then", async () => {
        const decode = spyOn(HTMLImageElement.prototype, "decode");
        onTestFinished(() => decode.mockRestore());
        const { url, upload } = await uploadImage(640, 480);
        const src = `${url}/rendered/@2xl`;
        // The upload is still ending, then it is moderated, then allowed but not served everywhere yet
        const asked = answerInfo([
          { moderationPending: false, availability: "unavailable" },
          pending(THUMBHASH),
          { moderationPending: false, availability: "available" },
        ]);
        upload();
        await waitFor(() => expect(decode).toHaveBeenCalled());
        await new Promise((resolve) => setTimeout(resolve, 20));
        decode.mockRejectedValueOnce(new Error("Not served yet"));

        mounted = binding.mount("image", { src: url, alt: "A cat" });
        const image = mounted.container.querySelector("img")!;
        await waitFor(() => expect(image.getAttribute("src")).toStartWith("blob:"));
        const shown: string[] = [];
        const observer = new MutationObserver(() => shown.push(image.getAttribute("src")!));
        observer.observe(image, { attributes: true, attributeFilter: ["src"] });
        onTestFinished(() => observer.disconnect());
        await waitFor(() => expect(image.getAttribute("src")).toBe(src), { timeout: 9000 });
        expect(asked.length).toBeGreaterThanOrEqual(4);
        await waitFor(() => expect(shown).toEqual([src]));

        // Shown again, as in a dialog that is opened again, it is there at once
        mounted.unmount();
        mounted = binding.mount("image", { src: url, alt: "A cat" });
        const again = mounted.container.querySelector("img")!;
        await waitFor(() => expect(again.getAttribute("src")).toStartWith("blob:"));
      }, 15_000);

      it("shows its blur instead where the page refuses the file, or it's huge", async () => {
        answerInfo([pending()]);
        const refused = await uploadImage(640, 480);
        refused.upload();
        mounted = binding.mount("image", { src: refused.url, alt: "" });
        let image = mounted.container.querySelector("img")!;
        fireEvent.error(image);
        await waitFor(() => expect(image.getAttribute("src")).toStartWith("blob:"));
        // What it showed before can report its failure late
        let complete = false;
        Object.defineProperty(image, "complete", { configurable: true, get: () => complete });
        fireEvent.error(image);
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(image.getAttribute("src")).toStartWith("blob:");
        complete = true;
        fireEvent.error(image);
        await waitFor(() => expect(image.getAttribute("src")).toStartWith("data:image/png"));
        mounted.unmount();

        const huge = await uploadImage(9000, 6000);
        huge.upload();
        mounted = binding.mount("image", { src: huge.url, alt: "" });
        image = mounted.container.querySelector("img")!;
        fireEvent.error(image);
        await waitFor(() => expect(image.getAttribute("src")).toStartWith("data:image/png"));
      }, 10_000);

      it("reports it once CalmLens refuses it, rather than trying again and again", async () => {
        const asked = answerInfo([403]);
        const { url, upload } = await uploadImage(640, 480);
        upload();
        await new Promise((resolve) => setTimeout(resolve, 20));
        mounted = binding.mount("image", { src: url, alt: "" });
        const image = mounted.container.querySelector("img")!;
        fireEvent.error(image);
        await waitFor(() => expect(asked).toHaveLength(1));
        await waitFor(() => expect(image.getAttribute("src")).toBe(`${url}/rendered/@2xl`));
        fireEvent.error(image);
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(asked).toHaveLength(1);
        expect(image.getAttribute("src")).toBe(`${url}/rendered/@2xl`);
      });

      it("shows the file as a transform will leave it, or its blur where that takes CalmLens", async () => {
        answerInfo([pending()]);
        const drawn = spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) =>
          done(new Blob(["cropped"], { type: "image/webp" })),
        );
        onTestFinished(() => drawn.mockRestore());
        const { url, upload } = await uploadImage(640, 480);
        upload();
        await new Promise((resolve) => setTimeout(resolve, 20));
        const show = (options: object) => {
          mounted?.unmount();
          mounted = binding.mount("image", { src: url, alt: "", ...options });
          return mounted.container.querySelector("img")!;
        };
        const cropped = show({ transform: "fit=cover,height=200,width=200" });
        await waitFor(() => expect(cropped.getAttribute("src")).toStartWith("blob:"));
        expect(drawn).toHaveBeenCalledTimes(1);

        const face = show({ lens: "avatar" });
        await waitFor(() => expect(face.getAttribute("src")).toStartWith("data:image/png"));
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(face.getAttribute("src")).toStartWith("data:image/png");
        expect(drawn).toHaveBeenCalledTimes(1);
      });
    });

    it("loads one that was allowed just after it was refused", async () => {
      answerInfo([{ moderationPending: false, availability: "available" }]);
      mounted = binding.mount("image", { src: ASSET, alt: "" });
      const image = mounted.container.querySelector("img")!;
      const loads = spyOn(image, "setAttribute");
      fireEvent.error(image);
      await waitFor(() => expect(loads).toHaveBeenCalledWith("src", src));
    });

    it("stops asking once it is unmounted", async () => {
      const asked = answerInfo([pending(THUMBHASH)]);
      mounted = binding.mount("image", { src: ASSET, alt: "" });
      fireEvent.error(mounted.container.querySelector("img")!);
      await waitFor(() => expect(asked).toHaveLength(1));
      mounted.unmount();
      mounted = undefined;
      await new Promise((resolve) => setTimeout(resolve, 1500));
      expect(asked).toHaveLength(1);
    }, 10_000);
  });

  it("applies the lens and the viewer's claims to every URL", () => {
    mounted = binding.mount("image", {
      src: ASSET,
      alt: "",
      lens: "avatar",
      widths: [100],
      viewerClaims: { region: "GB" },
    });
    const image = mounted.container.querySelector("img")!;
    expect(image.getAttribute("src")).toBe(
      `${ASSET}/rendered/@avatar,width=100?viewerClaims=%7B%22region%22%3A%22GB%22%7D`,
    );
  });

  it("emits 1x, 2x, 3x DPR srcSet without sizes when lens is set without widths or dpr", () => {
    mounted = binding.mount("image", {
      src: ASSET,
      alt: "Avatar",
      lens: "avatar",
    });
    const image = mounted.container.querySelector("img")!;
    expect(image.getAttribute("src")).toBe(`${ASSET}/rendered/@avatar`);
    expect(image.getAttribute("srcset")).toBe(
      `${ASSET}/rendered/@avatar 1x, ${ASSET}/rendered/@avatar,dpr=2 2x, ${ASSET}/rendered/@avatar,dpr=3 3x`,
    );
    expect(image.hasAttribute("sizes")).toBe(false);
  });

  it("shows the CDN's placeholder until the image loads", async () => {
    mounted = binding.mount("image", { src: ASSET, alt: "" });
    const image = mounted.container.querySelector("img")!;
    expect(image.style.getPropertyValue("--calmlens-placeholder")).toBe(
      `url("${ASSET}/placeholder")`,
    );
    expect(image.hasAttribute("data-cl-loaded")).toBe(false);
    image.dispatchEvent(new Event("load"));
    await waitFor(() => expect(image.hasAttribute("data-cl-loaded")).toBe(true));
  });

  it("leaves the placeholder out with placeholder none", () => {
    mounted = binding.mount("image", { src: ASSET, alt: "", placeholder: "none" });
    const image = mounted.container.querySelector("img")!;
    expect(image.style.getPropertyValue("--calmlens-placeholder")).toBe("");
  });
});

// hls.js is an optional peer the app registers, so the SDK bundles without it.
describe("CalmLensVideo with hls.js", () => {
  const canPlayType = HTMLMediaElement.prototype.canPlayType;
  const consoleWarn = console.warn;
  beforeEach(() => {
    // A browser that plays streams only through Media Source Extensions.
    HTMLMediaElement.prototype.canPlayType = () => "";
    (window as { MediaSource?: unknown }).MediaSource = class {};
  });
  afterEach(() => {
    HTMLMediaElement.prototype.canPlayType = canPlayType;
    delete (window as { MediaSource?: unknown }).MediaSource;
    console.warn = consoleWarn;
  });

  it("plays the rendered file, and tells the developer, until hls.js is registered", async () => {
    const warn = mock(() => {});
    console.warn = warn;
    for (const binding of MEDIA_BINDINGS) {
      mounted = binding.mount("video", { src: ASSET });
      const video = mounted.container.querySelector("video")!;
      await waitFor(() => expect(video.getAttribute("src")).toBe(`${ASSET}/rendered`));
      mounted.unmount();
      mounted = undefined;
    }
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("plays the stream through the hls.js the app registers", async () => {
    const loaded: { stream: string; media: HTMLMediaElement; config: unknown }[] = [];
    class FakeHls {
      static Events = { ERROR: "hlsError" };
      static isSupported = () => true;
      #stream = "";
      #config: unknown;
      constructor(config?: unknown) {
        this.#config = config;
      }
      on() {}
      loadSource(stream: string) {
        this.#stream = stream;
      }
      attachMedia(media: HTMLMediaElement) {
        loaded.push({ stream: this.#stream, media, config: this.#config });
      }
      stopLoad() {}
      destroy() {}
    }
    enableHls(async () => ({ default: FakeHls }));
    for (const binding of MEDIA_BINDINGS) {
      loaded.length = 0;
      mounted = binding.mount("video", { src: ASSET });
      const video = mounted.container.querySelector("video")!;
      // Compared as plain values: Bun on Linux runs out of memory formatting a happy-dom element
      // into the failure message each retry builds before hls.js has loaded.
      await waitFor(() =>
        expect(
          loaded.map(({ stream, media, config }) => ({
            stream,
            video: media === video,
            config,
          })),
        ).toEqual([
          {
            stream: `${ASSET}/hls/index.m3u8`,
            video: true,
            config: {
              capLevelToPlayerSize: true,
              startLevel: 0,
              abrEwmaDefaultEstimate: 250_000,
            },
          },
        ]),
      );
      expect(video.hasAttribute("src")).toBe(false);
      mounted.unmount();
      mounted = undefined;
    }
  });
});

describe.each(MEDIA_BINDINGS)("CalmLensVideo ($name)", (binding) => {
  const canPlayType = HTMLMediaElement.prototype.canPlayType;
  afterEach(() => {
    HTMLMediaElement.prototype.canPlayType = canPlayType;
  });

  it("plays the rendered file with the preview still as poster where HLS can't play", async () => {
    HTMLMediaElement.prototype.canPlayType = () => "";
    mounted = binding.mount("video", { src: ASSET });
    const video = mounted.container.querySelector("video")!;
    await waitFor(() => expect(video.getAttribute("src")).toBe(`${ASSET}/rendered`));
    expect(video.getAttribute("poster")).toBe(`${ASSET}/preview`);
    expect(video.controls).toBe(true);
  });

  it("plays the adaptive stream natively where the browser plays HLS", async () => {
    HTMLMediaElement.prototype.canPlayType = (type) =>
      type === "application/vnd.apple.mpegurl" ? "maybe" : "";
    mounted = binding.mount("video", { src: ASSET });
    const video = mounted.container.querySelector("video")!;
    await waitFor(() => expect(video.src).toBe(`${ASSET}/hls/index.m3u8`));
  });

  it("falls back to the rendered file when the stream fails", async () => {
    HTMLMediaElement.prototype.canPlayType = (type) =>
      type === "application/vnd.apple.mpegurl" ? "maybe" : "";
    mounted = binding.mount("video", { src: ASSET });
    const video = mounted.container.querySelector("video")!;
    await waitFor(() => expect(video.src).toBe(`${ASSET}/hls/index.m3u8`));
    video.dispatchEvent(new Event("error"));
    await waitFor(() => expect(video.src).toBe(`${ASSET}/rendered`));
  });

  it("plays a lens's own stream, and the lens's file while it is being prepared", async () => {
    HTMLMediaElement.prototype.canPlayType = (type) =>
      type === "application/vnd.apple.mpegurl" ? "maybe" : "";
    mounted = binding.mount("video", { src: ASSET, lens: "square" });
    const video = mounted.container.querySelector("video")!;
    await waitFor(() => expect(video.src).toBe(`${ASSET}/hls/@square/index.m3u8`));
    // The CDN has no stream to answer the first play with.
    video.dispatchEvent(new Event("error"));
    await waitFor(() => expect(video.src).toBe(`${ASSET}/rendered/@square`));
  });

  it("plays only the file without a stream, and no poster with poster false", async () => {
    HTMLMediaElement.prototype.canPlayType = () => "maybe";
    mounted = binding.mount("video", { src: ASSET, stream: false, poster: false });
    const video = mounted.container.querySelector("video")!;
    await waitFor(() => expect(video.src).toBe(`${ASSET}/rendered`));
    expect(video.hasAttribute("poster")).toBe(false);
  });

  it("shows the video's captions through a track", async () => {
    mounted = binding.mount("video", { src: ASSET, messages: { captions: "msg:captions" } });
    const video = mounted.container.querySelector("video")!;
    const track = await waitFor(() => video.querySelector("track")!);

    expect(track.getAttribute("src")).toBe(`${ASSET}/captions.vtt`);
    expect(track.getAttribute("kind")).toBe("captions");
    expect(track.getAttribute("label")).toBe("msg:captions");
    expect(track.hasAttribute("default")).toBe(true);
    // The CDN is another origin, whose track the browser loads only through CORS.
    expect(video.getAttribute("crossorigin")).toBe("anonymous");
  });

  it("sets the captions track aside while the stream plays natively, and back on the file", async () => {
    // The playlist lists the same captions, which the browser shows itself when it plays HLS.
    HTMLMediaElement.prototype.canPlayType = (type) =>
      type === "application/vnd.apple.mpegurl" ? "maybe" : "";
    mounted = binding.mount("video", { src: ASSET });
    const video = mounted.container.querySelector("video")!;
    await waitFor(() => expect(video.src).toBe(`${ASSET}/hls/index.m3u8`));
    const track = video.querySelector(`track[src="${ASSET}/captions.vtt"]`)!;
    expect(track.getAttribute("kind")).toBe("metadata");

    video.dispatchEvent(new Event("error"));
    await waitFor(() => expect(video.src).toBe(`${ASSET}/rendered`));
    expect(track.getAttribute("kind")).toBe("captions");
  });

  it("leaves the captions out with captions false", async () => {
    mounted = binding.mount("video", { src: ASSET, captions: false });
    const video = mounted.container.querySelector("video")!;
    await waitFor(() => expect(video.getAttribute("poster")).toBe(`${ASSET}/preview`));

    expect(video.querySelector("track")).toBeNull();
    expect(video.hasAttribute("crossorigin")).toBe(false);
  });
});

describe.each(MEDIA_BINDINGS)("CalmLensAudio ($name)", (binding) => {
  const canPlayType = HTMLMediaElement.prototype.canPlayType;
  beforeEach(() => {
    HTMLMediaElement.prototype.canPlayType = () => "";
  });
  afterEach(() => {
    HTMLMediaElement.prototype.canPlayType = canPlayType;
  });
  const part = (name: string) =>
    mounted!.container.querySelector<HTMLElement>(`[data-cl-part="${name}"]`);

  it("plays the rendered file with its waveform as the controls where HLS can't play", async () => {
    mounted = binding.mount("audio", { src: ASSET });
    const audio = mounted.container.querySelector("audio")!;
    await waitFor(() => expect(audio.getAttribute("src")).toBe(`${ASSET}/rendered`));
    expect(audio.controls).toBe(false);
    expect(part("timeline-play")).not.toBeNull();
    expect(part("timeline-track")).not.toBeNull();
    expect(audio.querySelector("track")!.getAttribute("src")).toBe(`${ASSET}/captions.vtt`);
  });

  it("plays the adaptive stream where the browser can, then the file if it fails", async () => {
    HTMLMediaElement.prototype.canPlayType = (type) =>
      type === "application/vnd.apple.mpegurl" ? "maybe" : "";
    mounted = binding.mount("audio", { src: ASSET });
    const audio = mounted.container.querySelector("audio")!;
    await waitFor(() => expect(audio.src).toBe(`${ASSET}/hls/index.m3u8`));
    audio.dispatchEvent(new Event("error"));
    await waitFor(() => expect(audio.src).toBe(`${ASSET}/rendered`));
  });

  it("colours what has played, and seeks where the waveform is pressed", async () => {
    mounted = binding.mount("audio", { src: ASSET, stream: false, peaks: [0.2, 0.8] });
    const audio = mounted.container.querySelector("audio")!;
    Object.defineProperty(audio, "duration", { configurable: true, get: () => 100 });
    Object.defineProperty(audio, "readyState", { configurable: true, get: () => 4 });
    const track = await waitFor(() => part("timeline-track")!);
    audio.dispatchEvent(new Event("durationchange"));
    track.getBoundingClientRect = () => ({ left: 10, width: 200 }) as DOMRect;
    fireEvent.pointerDown(track, { button: 0, pointerId: 1, clientX: 60 });
    fireEvent.pointerUp(track, { button: 0, pointerId: 1, clientX: 60 });

    expect(audio.currentTime).toBe(25);
    expect(track.style.getPropertyValue("--calmlens-played")).toBe("25%");
  });

  it("keeps the browser's own controls without a waveform", async () => {
    mounted = binding.mount("audio", { src: ASSET, waveform: false, captions: false });
    const audio = mounted.container.querySelector("audio")!;
    await waitFor(() => expect(audio.controls).toBe(true));
    expect(part("timeline-track")).toBeNull();
    expect(audio.querySelector("track")).toBeNull();
  });

  it("shows only the waveform with controls false", async () => {
    mounted = binding.mount("audio", {
      src: ASSET,
      stream: false,
      controls: false,
      peaks: [0.2, 0.8],
    });
    await waitFor(() => expect(part("timeline-track")).not.toBeNull());
    expect(part("timeline-play")).toBeNull();
    expect(part("timeline-times")).toBeNull();
    expect(mounted.container.querySelector("audio")!.controls).toBe(false);
  });
});

describe.each(MEDIA_BINDINGS)("CalmLensMediaPicker ($name)", (binding) => {
  const grid = (container: HTMLElement) =>
    within(container).getByRole("listbox", { name: messages.pickerFiles });

  it("reuses a server page until the reader opens another folder", async () => {
    const api = fakeApi({
      fldr_products: {
        items: [asset("ast_shoe", "fldr_products")],
        folders: [],
        nextCursor: null,
      },
    });
    mounted = binding.mount("picker", {
      projectId: PROJECT,
      initialPage: TOP,
      token: "clct_1",
      messages,
      fetch: api.fetch,
    });
    const { container } = mounted;
    within(grid(container)).getByRole("option", { name: "ast_a.jpg" });
    expect(api.requests).toHaveLength(0);
    fireEvent.click(within(container).getByRole("button", { name: "products" }));
    await within(container).findByRole("option", { name: "ast_shoe.jpg" });
    expect(api.assetRequests().map(({ url }) => url.searchParams.get("folderId"))).toEqual([
      "fldr_products",
    ]);
  });

  it("lists the project's assets and folders with the client token", async () => {
    const api = fakeApi({ null: TOP });
    mounted = binding.mount("picker", {
      projectId: PROJECT,
      token: "clct_1",
      messages,
      fetch: api.fetch,
    });
    const list = await waitFor(() => grid(mounted!.container));
    await waitFor(() => expect(within(list).getAllByRole("option")).toHaveLength(3));
    within(list).getByRole("option", { name: "ast_a.jpg" });
    within(mounted.container).getByRole("button", { name: "products" });
    const [assetsRequest] = api.assetRequests();
    expect(assetsRequest?.url.pathname).toBe(`/v1/projects/${PROJECT}/assets`);
    expect(assetsRequest?.url.searchParams.get("folderId")).toBe("null");
    expect(assetsRequest?.authorization).toBe("Bearer clct_1");
    const foldersRequest = api.requests.find((r) => r.url.pathname.endsWith("/folders"));
    expect(foldersRequest?.url.pathname).toBe(`/v1/projects/${PROJECT}/folders`);
    expect(foldersRequest?.url.searchParams.has("parentId")).toBe(false);
  });

  it("opens a folder and goes back through the path", async () => {
    const api = fakeApi({
      null: TOP,
      fldr_products: {
        items: [asset("ast_shoe", "fldr_products")],
        folders: [],
        nextCursor: null,
      },
    });
    mounted = binding.mount("picker", {
      projectId: PROJECT,
      token: "clct_1",
      messages,
      fetch: api.fetch,
    });
    const { container } = mounted;
    fireEvent.click(await within(container).findByRole("button", { name: "products" }));
    await within(container).findByRole("option", { name: "ast_shoe.jpg" });
    expect(api.assetRequests().at(-1)?.url.searchParams.get("folderId")).toBe("fldr_products");
    expect(
      within(container).getByRole("button", { name: "products" }).getAttribute("aria-current"),
    ).toBe("location");
    fireEvent.click(within(container).getByRole("button", { name: messages.pickerAllFiles }));
    await within(container).findByRole("option", { name: "ast_a.jpg" });
  });

  it("announces singular pickerFile for 1 file and plural pickerFiles for multiple files", async () => {
    const api = fakeApi({
      null: TOP,
      fldr_products: {
        items: [asset("ast_shoe", "fldr_products")],
        folders: [],
        nextCursor: null,
      },
    });
    mounted = binding.mount("picker", {
      projectId: PROJECT,
      token: "clct_1",
      messages,
      fetch: api.fetch,
    });
    const { container } = mounted;
    await within(container).findByText("3 msg:files");
    fireEvent.click(within(container).getByRole("button", { name: "products" }));
    await within(container).findByText("1 msg:file");
  });

  it("returns the chosen asset's ID, URL and alt text", async () => {
    const onSelect = mock((_assets: PickedAsset[]) => {});
    const api = fakeApi({ null: TOP });
    mounted = binding.mount("picker", {
      projectId: PROJECT,
      token: "clct_1",
      messages,
      fetch: api.fetch,
      onSelect,
    });
    const { container } = mounted;
    const select = within(container).getByRole("button", { name: messages.pickerSelect });
    expect((select as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(await within(container).findByRole("option", { name: "ast_a.jpg" }));
    // One asset at a time: choosing another replaces it.
    fireEvent.click(within(container).getByRole("option", { name: "ast_b.jpg" }));
    expect(
      within(container).getByRole("option", { name: "ast_a.jpg" }).getAttribute("aria-selected"),
    ).toBe("false");
    fireEvent.click(within(container).getByRole("button", { name: messages.pickerSelect }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(
      onSelect.mock.calls[0]![0].map(({ id, url, altText }) => ({ id, url, altText })),
    ).toEqual([
      {
        id: "ast_b",
        url: "https://cdn.calmlens.com/v1/assets/proj_1/ast_b/rendered",
        altText: "Photo ast_b",
      },
    ]);
  });

  it("chooses several with multiple, up to maxSelected, from the keyboard", async () => {
    const onSelect = mock((_assets: PickedAsset[]) => {});
    const api = fakeApi({ null: TOP });
    mounted = binding.mount("picker", {
      projectId: PROJECT,
      token: "clct_1",
      messages,
      multiple: true,
      maxSelected: 2,
      fetch: api.fetch,
      onSelect,
    });
    const { container } = mounted;
    const first = await within(container).findByRole("option", { name: "ast_a.jpg" });
    expect(grid(container).getAttribute("aria-multiselectable")).toBe("true");
    expect(first.tabIndex).toBe(0);
    first.focus();
    fireEvent.keyDown(first, { key: " " });
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    expect(document.activeElement?.textContent).toContain("ast_b.jpg");
    fireEvent.keyDown(document.activeElement!, { key: " " });
    fireEvent.keyDown(document.activeElement!, { key: "End" });
    // A third is refused at the limit.
    fireEvent.keyDown(document.activeElement!, { key: " " });
    expect(
      within(container).getByRole("option", { name: "ast_c.jpg" }).getAttribute("aria-selected"),
    ).toBe("false");
    fireEvent.keyDown(document.activeElement!, { key: "Home" });
    fireEvent.keyDown(document.activeElement!, { key: "Enter" });
    expect(onSelect.mock.calls[0]![0].map(({ id }) => id)).toEqual(["ast_a", "ast_b"]);
  });

  it("searches every folder", async () => {
    const api = fakeApi({
      null: TOP,
      shoe: { items: [asset("ast_shoe", "fldr_products")], folders: [], nextCursor: null },
    });
    mounted = binding.mount("picker", {
      projectId: PROJECT,
      token: "clct_1",
      messages,
      fetch: api.fetch,
    });
    const { container } = mounted;
    await within(container).findByRole("option", { name: "ast_a.jpg" });
    const search = within(container).getByRole("searchbox", { name: messages.pickerSearch });
    fireEvent.input(search, { target: { value: "shoe" } });
    await within(container).findByRole("option", { name: "ast_shoe.jpg" });
    const lastRequest = api.requests.at(-1)!;
    expect(lastRequest.url.pathname).toBe(`/v1/projects/${PROJECT}/assets/search`);
    expect(lastRequest.url.searchParams.get("query")).toBe("shoe");
    expect(lastRequest.url.searchParams.has("folderId")).toBe(false);
  });

  it("loads the next page with the cursor", async () => {
    const api = fakeApi({
      null: { ...TOP, nextCursor: "page2" },
      page2: { items: [asset("ast_d")], folders: [], nextCursor: null },
    });
    mounted = binding.mount("picker", {
      projectId: PROJECT,
      token: "clct_1",
      messages,
      fetch: api.fetch,
    });
    const { container } = mounted;
    fireEvent.click(
      await within(container).findByRole("button", { name: messages.pickerLoadMore }),
    );
    await within(container).findByRole("option", { name: "ast_d.jpg" });
    expect(within(container).getAllByRole("option")).toHaveLength(4);
  });

  it("renews an expired token from getToken and lists again", async () => {
    const getToken = mock(async () => "clct_fresh");
    const api = fakeApi({ null: TOP }, (token) =>
      token === "clct_old" ? "client-token/expired" : undefined,
    );
    mounted = binding.mount("picker", {
      projectId: PROJECT,
      token: "clct_old",
      getToken,
      messages,
      fetch: api.fetch,
    });
    await within(mounted.container).findByRole("option", { name: "ast_a.jpg" });
    expect(getToken).toHaveBeenCalledTimes(1);
    expect(api.assetRequests().map((request) => request.authorization)).toEqual([
      "Bearer clct_old",
      "Bearer clct_fresh",
    ]);
  });

  it("renews a token from tokenUrl, posting the project's ID and the page's CSRF token", async () => {
    const csrf = document.createElement("meta");
    csrf.name = "csrf-token";
    csrf.content = "csrf_page_token";
    document.head.append(csrf);
    onTestFinished(() => csrf.remove());
    const api = fakeApi({ null: TOP }, (token) =>
      token === "clct_fresh" ? undefined : "client-token/invalid",
    );
    const fetch = mock(async (url: string, init: RequestInit) =>
      url === "/api/client-token" ? Response.json({ token: "clct_fresh" }) : api.fetch(url, init),
    );
    mounted = binding.mount("picker", {
      projectId: PROJECT,
      token: "clct_old",
      tokenUrl: "/api/client-token",
      messages,
      fetch,
    });
    await within(mounted.container).findByRole("option", { name: "ast_a.jpg" });
    const renewal = fetch.mock.calls.find(([url]) => url === "/api/client-token")!;
    expect(renewal[1].method).toBe("POST");
    expect(JSON.parse(String(renewal[1].body))).toEqual({ projectId: PROJECT });
    expect(new Headers(renewal[1].headers).get("x-csrf-token")).toBe("csrf_page_token");
    expect(api.assetRequests().map((request) => request.authorization)).toEqual([
      "Bearer clct_old",
      "Bearer clct_fresh",
    ]);
  });

  it("shows the refusal's message with a retry", async () => {
    let refuse = true;
    const api = fakeApi({ null: TOP }, () => (refuse ? "client-token/invalid" : undefined));
    mounted = binding.mount("picker", {
      projectId: PROJECT,
      token: "clct_1",
      messages,
      fetch: api.fetch,
    });
    const { container } = mounted;
    await waitFor(() =>
      expect(within(container).getByRole("status").textContent).toBe(
        messages["client-token/invalid"],
      ),
    );
    refuse = false;
    fireEvent.click(within(container).getByRole("button", { name: messages.retry }));
    await within(container).findByRole("option", { name: "ast_a.jpg" });
  });

  it("shows the cancel button only with onCancel", async () => {
    const onCancel = mock(() => {});
    const api = fakeApi({ null: TOP });
    mounted = binding.mount("picker", {
      projectId: PROJECT,
      token: "clct_1",
      messages,
      fetch: api.fetch,
      onCancel,
    });
    fireEvent.click(within(mounted.container).getByRole("button", { name: messages.pickerCancel }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    mounted.unmount();
    mounted = binding.mount("picker", {
      projectId: PROJECT,
      token: "clct_1",
      messages,
      fetch: api.fetch,
    });
    expect(
      within(mounted.container).queryByRole("button", { name: messages.pickerCancel }),
    ).toBeNull();
  });

  it("updates tile selection in place without recreating tile elements", async () => {
    const api = fakeApi({ null: TOP });
    mounted = binding.mount("picker", {
      projectId: PROJECT,
      initialPage: TOP,
      token: "clct_1",
      multiple: true,
      messages,
      fetch: api.fetch,
    });
    const optionA = within(grid(mounted.container)).getByRole("option", { name: "ast_a.jpg" });
    const thumbA = optionA.querySelector("img")!;
    fireEvent.click(optionA);
    await waitFor(() => expect(optionA.getAttribute("aria-selected")).toBe("true"));
    expect(within(grid(mounted.container)).getByRole("option", { name: "ast_a.jpg" })).toBe(
      optionA,
    );
    expect(optionA.querySelector("img")).toBe(thumbA);
  });
});

describe("createMediaPicker remount", () => {
  it("renders folders and items again after destroy and remount on the same element", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    onTestFinished(() => host.remove());

    const page: PickerPage = {
      items: [asset("ast_remount")],
      folders: [{ id: "fldr_photos", name: "Photos" }],
      nextCursor: null,
    };
    const selected: PickedAsset[][] = [];
    const first = createMediaPicker(host, {
      projectId: PROJECT,
      token: "clct_1",
      initialPage: page,
      messages,
      onSelect: () => {},
    });
    expect(within(host).getByRole("option", { name: "ast_remount.jpg" })).toBeInstanceOf(
      HTMLElement,
    );
    first.destroy();
    expect(host.childElementCount).toBe(0);

    const second = createMediaPicker(host, {
      projectId: PROJECT,
      token: "clct_1",
      initialPage: page,
      messages,
      onSelect: (items) => selected.push([...items]),
    });
    onTestFinished(() => second.destroy());

    const view = within(host);
    expect(view.getByRole("button", { name: "Photos" })).toBeInstanceOf(HTMLElement);
    fireEvent.click(view.getByRole("option", { name: "ast_remount.jpg" }));
    fireEvent.click(view.getByRole("button", { name: messages.pickerSelect }));
    await waitFor(() => expect(selected).toHaveLength(1));
    expect(selected[0]?.map((item) => item.id)).toEqual(["ast_remount"]);
  });

  it("handles onExpired on React CalmLensImage without forwarding it onto the img element", async () => {
    const errorSpy = spyOn(console, "error").mockImplementation(() => {});
    onTestFinished(() => errorSpy.mockRestore());

    const container = document.body.appendChild(document.createElement("div"));
    const root = createRoot(container);
    onTestFinished(() => {
      root.unmount();
      container.remove();
    });

    const onExpired = mock(async () => "https://cdn.calmlens.com/v1/assets/proj_1/ast_fresh");
    flushSync(() =>
      root.render(
        createElement(CalmLensImage, {
          src: `${ASSET}?token=expired`,
          alt: "Signed",
          onExpired,
        }),
      ),
    );

    const image = container.querySelector("img")!;
    expect(image.hasAttribute("onexpired")).toBe(false);
    expect(image.hasAttribute("onExpired")).toBe(false);
    expect((image as unknown as Record<string, unknown>).onExpired).toBeUndefined();
    const unknownPropWarnings = errorSpy.mock.calls.filter(([msg]) =>
      String(msg).includes("onExpired"),
    );
    expect(unknownPropWarnings).toEqual([]);

    fireEvent.error(image);
    await waitFor(() => expect(onExpired).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(image.getAttribute("src")).toBe(
        "https://cdn.calmlens.com/v1/assets/proj_1/ast_fresh/rendered/@2xl",
      ),
    );
  });

  it("handles onExpired on Svelte CalmLensImage without forwarding it onto the img element", async () => {
    const container = document.body.appendChild(document.createElement("div"));
    const onExpired = mock(async () => "https://cdn.calmlens.com/v1/assets/proj_1/ast_fresh");
    const component = mountSvelte(SvelteCalmLensImage, {
      target: container,
      props: {
        src: `${ASSET}?token=expired`,
        alt: "Signed",
        onExpired,
      },
    });
    flushSvelte();
    onTestFinished(() => {
      void unmountSvelte(component);
      container.remove();
    });

    const image = container.querySelector("img")!;
    expect(image.hasAttribute("onexpired")).toBe(false);
    expect(image.hasAttribute("onExpired")).toBe(false);

    fireEvent.error(image);
    await waitFor(() => expect(onExpired).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(image.getAttribute("src")).toBe(
        "https://cdn.calmlens.com/v1/assets/proj_1/ast_fresh/rendered/@2xl",
      ),
    );
  });

  it("omits empty-files status when a folder has subfolders, but keeps it when empty or filtered to 0 items", async () => {
    const emptyWithFolders: PickerPage = {
      items: [],
      folders: [{ id: "fldr_sub", name: "Subfolder" }],
      nextCursor: null,
    };
    const emptyFolder: PickerPage = {
      items: [],
      folders: [],
      nextCursor: null,
    };
    const host = document.body.appendChild(document.createElement("div"));
    const api = fakeApi({
      null: emptyWithFolders,
      fldr_sub: emptyFolder,
      missing: emptyFolder,
    });
    const picker = createMediaPicker(host, {
      projectId: PROJECT,
      token: "clct_1",
      messages: { ...messages, pickerNoMatches: "msg:no-matches" },
      fetch: api.fetch,
    });
    onTestFinished(() => {
      picker.destroy();
      host.remove();
    });

    await within(host).findByRole("button", { name: "Subfolder" });
    const status = host.querySelector('[data-cl-part="picker-status"]') as HTMLElement;
    expect(status.hidden).toBe(true);
    expect(status.textContent).toBe("");

    // Opening a subfolder with neither folders nor files shows pickerEmpty.
    fireEvent.click(within(host).getByRole("button", { name: "Subfolder" }));
    await waitFor(() => expect(status.textContent).toBe(messages.pickerEmpty));
    expect(status.hidden).toBe(false);

    // Returning to root with an active accept filter shows pickerEmpty even with subfolders.
    picker.update({
      projectId: PROJECT,
      token: "clct_1",
      accept: "image/*",
      messages: { ...messages, pickerNoMatches: "msg:no-matches" },
      fetch: api.fetch,
    });
    await waitFor(() => expect(status.textContent).toBe(messages.pickerEmpty));
    expect(status.hidden).toBe(false);

    // Search yielding 0 items shows pickerNoMatches.
    const search = within(host).getByRole("searchbox", { name: messages.pickerSearch });
    fireEvent.input(search, { target: { value: "missing" } });
    await waitFor(() => expect(status.textContent).toBe("msg:no-matches"));
    expect(status.hidden).toBe(false);
  });
});
