import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { waitFor, within } from "@testing-library/dom";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { createApp, h, ref } from "vue";
import type { AssetAvailability } from "../src";
import * as react from "../src/react";
import type { ViewerAsset } from "../src/ui";
import * as vue from "../src/vue";
import { BINDINGS, type Mounted } from "./bindings";

// CalmLensAsset in every binding: what it shows for each kind of asset from its asset URL and
// display info, when it reads `/info`, and how it follows the CDN when content stops loading.

const PROJECT_ID = "proj_8fK2mQx7Lp4NvB3tRz9Y";
const CDN = "https://cdn.calmlens.com/v1";
const SRC = `${CDN}/assets/${PROJECT_ID}/sig_grant`;
const FRESH = `${CDN}/assets/${PROJECT_ID}/sig_fresh`;
const ALT = "A cat on a sofa";
const messages = {
  unavailable: "msg:unavailable",
  reveal: "msg:reveal",
  sensitiveTitle: "msg:sensitive",
  openDocument: "msg:open-document",
  openWebsite: "msg:open {host}",
  play: "msg:play",
  captions: "msg:captions",
  open: "msg:open",
};

const preview = { width: 640, height: 360, thumbhash: null, averageColor: "#223344" };
const info = (
  type: string,
  content: NonNullable<ViewerAsset["content"]>,
  extra: Partial<ViewerAsset> = {},
): ViewerAsset => ({
  id: "asset-1",
  projectId: PROJECT_ID,
  type,
  externalUrl: null,
  availability: "available",
  content: { format: null, hls: null, preview: null, rendered: null, ...content },
  ...extra,
});
const IMAGE = info("image", {
  format: "image/png",
  rendered: { kind: "image", width: 640, height: 360 },
  preview,
});
const VIDEO = info("video", { rendered: { kind: "video", width: 640, height: 360 }, preview });
const AUDIO = info("audio", { rendered: { kind: "audio", peaks: [0.2, 0.8] }, preview });

/** Answers the component's requests: `/info` with `infoFor(url)`, anything else with text. */
let requests: string[] = [];
let infoFor: (url: string) => Response = () => Response.json(IMAGE);
let textFor: (url: string) => Response = () => new Response("hello <b>world</b>");
const originalFetch = globalThis.fetch;
beforeEach(() => {
  requests = [];
  infoFor = () => Response.json(IMAGE);
  textFor = () => new Response("hello <b>world</b>");
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    requests.push(url);
    return new URL(url).pathname.endsWith("/info") ? infoFor(url) : textFor(url);
  }) as typeof fetch;
});

let mounted: Mounted | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  globalThis.fetch = originalFetch;
});
const view = () => within(mounted?.container ?? document.body);
const infoRequests = () => requests.filter((url) => new URL(url).pathname.endsWith("/info"));
const settled = () => new Promise((resolve) => setTimeout(resolve, 30));

for (const binding of BINDINGS) {
  describe(`${binding.name} CalmLensAsset`, () => {
    it("requests nothing before it has a src", async () => {
      mounted = binding.mountAsset({ alt: ALT, messages });
      await settled();

      expect(requests).toEqual([]);
      expect(view().queryByRole("img", { name: ALT })).toBeNull();
    });

    it("reads the info when it isn't passed, then shows the image beneath the asset URL", async () => {
      mounted = binding.mountAsset({ src: SRC, alt: ALT, messages });
      const image = await view().findByRole("img", { name: ALT });

      expect(image.getAttribute("src")).toBe(`${SRC}/rendered`);
      expect(infoRequests()).toEqual([`${SRC}/info`]);
    });

    it("renders from the passed info without reading it", async () => {
      mounted = binding.mountAsset({ src: SRC, info: IMAGE, alt: ALT, messages });
      const image = await view().findByRole("img", { name: ALT });
      await settled();

      expect(image.getAttribute("src")).toBe(`${SRC}/rendered`);
      expect(infoRequests()).toEqual([]);
    });

    it("describes an image with the asset's own alt text when given no alt", async () => {
      infoFor = () => Response.json({ ...IMAGE, altText: "A tabby asleep in the sun" });
      mounted = binding.mountAsset({ src: SRC, messages });

      const image = await view().findByRole("img", { name: "A tabby asleep in the sun" });
      expect(image.getAttribute("src")).toBe(`${SRC}/rendered`);
    });

    it("keeps an empty alt decorative over the asset's own alt text", async () => {
      mounted = binding.mountAsset({
        src: SRC,
        info: { ...IMAGE, altText: "A tabby asleep in the sun" },
        alt: "",
        messages,
      });
      await settled();

      expect(mounted.container.querySelector(`img[src="${SRC}/rendered"]`)).not.toBeNull();
      expect(view().queryByRole("img", { name: "A tabby asleep in the sun" })).toBeNull();
    });

    it("sends the viewer claims with the info and every resource", async () => {
      const claims = encodeURIComponent(JSON.stringify({ region: "GB", ageConfirmed: true }));
      mounted = binding.mountAsset({
        src: SRC,
        viewerClaims: { region: "GB", ageConfirmed: true },
        alt: ALT,
        messages,
      });
      const image = await view().findByRole("img", { name: ALT });

      expect(infoRequests()).toEqual([`${SRC}/info?viewerClaims=${claims}`]);
      expect(image.getAttribute("src")).toBe(`${SRC}/rendered?viewerClaims=${claims}`);
    });

    it("shows the unavailable notice for content the viewer can't see", async () => {
      infoFor = () => Response.json({ ...IMAGE, availability: "unavailable" });
      mounted = binding.mountAsset({ src: SRC, alt: ALT, messages });

      expect((await view().findByText(messages.unavailable)).textContent).toBe(
        messages.unavailable,
      );
      expect(view().queryByRole("img", { name: ALT })).toBeNull();
    });

    it("deduplicates consecutive identical availability-change emissions across refreshes", async () => {
      const seen: AssetAvailability[] = [];
      const onAvailabilityChange = mock((availability: AssetAvailability) => {
        seen.push(availability);
      });
      mounted = binding.mountAsset({
        src: SRC,
        info: IMAGE,
        alt: ALT,
        messages,
        onExpired: async () => FRESH,
        onAvailabilityChange,
      });
      await binding.settleImage(await view().findByRole("img", { name: ALT }), "error");
      await waitFor(() =>
        expect(view().getByRole("img", { name: ALT }).getAttribute("src")).toBe(
          `${FRESH}/rendered`,
        ),
      );
      await settled();
      expect(seen).toEqual(["available"]);
    });

    it("keeps age-restricted content behind the notice, revealing on request", async () => {
      const onAgeConfirmRequest = mock(() => {});
      mounted = binding.mountAsset({
        src: SRC,
        info: { ...IMAGE, availability: "age-restricted" },
        alt: ALT,
        messages,
        onAgeConfirmRequest,
      });
      await view().findByText(messages.sensitiveTitle);
      expect(view().queryByRole("img", { name: ALT })).toBeNull();

      (await view().findByRole("button", { name: messages.reveal })).click();
      expect(onAgeConfirmRequest).toHaveBeenCalledTimes(1);
    });

    it("shows the notice when the CDN refuses content the info said was available", async () => {
      infoFor = () => Response.json({ ...IMAGE, availability: "unavailable" });
      mounted = binding.mountAsset({ src: SRC, info: IMAGE, alt: ALT, messages });
      await binding.settleImage(await view().findByRole("img", { name: ALT }), "error");

      expect((await view().findByText(messages.unavailable)).textContent).toBe(
        messages.unavailable,
      );
      expect(infoRequests()).toEqual([`${SRC}/info`]);
    });

    it("reports a load error when the image fails though the CDN says the asset is available", async () => {
      const errors: unknown[] = [];
      const onError = mock((error: Error) => {
        errors.push(error);
      });
      mounted = binding.mountAsset({
        src: SRC,
        info: IMAGE,
        alt: ALT,
        messages,
        onError,
      });
      await binding.settleImage(await view().findByRole("img", { name: ALT }), "error");

      await waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
      expect(errors[0]).toBeInstanceOf(Error);
      expect(infoRequests()).toEqual([`${SRC}/info`]);
      await settled();
      expect(onError).toHaveBeenCalledTimes(1);
    });

    it("passes an Error to onError when a mounted viewer fails", async () => {
      textFor = () => new Response("server error", { status: 500 });
      const errors: unknown[] = [];
      const onError = mock((error: Error) => {
        errors.push(error);
      });
      mounted = binding.mountAsset({
        src: SRC,
        info: info("plaintext-document", {}),
        alt: ALT,
        messages,
        onError,
      });

      await waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
      expect(errors[0]).toBeInstanceOf(Error);
    });

    it("loads beneath a fresh asset URL from onExpired when the image fails", async () => {
      const onExpired = mock(async () => FRESH);
      mounted = binding.mountAsset({ src: SRC, info: IMAGE, alt: ALT, messages, onExpired });
      await binding.settleImage(await view().findByRole("img", { name: ALT }), "error");

      await waitFor(() =>
        expect(view().getByRole("img", { name: ALT }).getAttribute("src")).toBe(
          `${FRESH}/rendered`,
        ),
      );
      expect(onExpired).toHaveBeenCalledTimes(1);
    });

    it("refreshes an expired asset URL whose info the CDN refuses", async () => {
      infoFor = (url) =>
        url.startsWith(SRC)
          ? Response.json({ code: "signed-url/expired" }, { status: 403 })
          : Response.json(IMAGE);
      const onExpired = mock(async () => FRESH);
      mounted = binding.mountAsset({ src: SRC, alt: ALT, messages, onExpired });
      const image = await view().findByRole("img", { name: ALT });

      expect(image.getAttribute("src")).toBe(`${FRESH}/rendered`);
      expect(onExpired).toHaveBeenCalledTimes(1);
    });

    it("shows the preview still with display=preview", async () => {
      mounted = binding.mountAsset({
        src: SRC,
        info: VIDEO,
        display: "preview",
        image: { lens: "card" },
        alt: ALT,
        messages,
      });
      const still = await view().findByRole("img", { name: ALT });

      expect(still.getAttribute("src")).toBe(`${SRC}/preview/@card`);
    });

    it("uses the document override before the generic file icon and treats it as data", async () => {
      const files = mock(() => "M1 2");
      const documents = mock(
        () => '"></path></svg><a href="https://example.org/">Injected</a><svg><path d="',
      );
      mounted = binding.mountAsset({
        src: SRC,
        info: info("multimedia-document", {}),
        display: "preview",
        alt: ALT,
        icons: {
          get file() {
            return files();
          },
          get "file:documents"() {
            return documents();
          },
        },
      });
      await view().findByRole("img", { name: ALT });
      expect(documents).toHaveBeenCalled();
      expect(files).not.toHaveBeenCalled();
      expect(view().queryByRole("link", { hidden: true })).toBeNull();
    });

    it("shows a file icon for an asset with nothing to show", async () => {
      mounted = binding.mountAsset({
        src: SRC,
        info: info("multimedia-document", {}),
        display: "preview",
        alt: ALT,
        messages,
      });

      expect((await view().findByRole("img", { name: ALT })).getAttribute("src")).toBeNull();
    });

    it("plays video from the rendered file with its poster", async () => {
      mounted = binding.mountAsset({ src: SRC, info: VIDEO, alt: ALT, messages });
      const video = await view().findByLabelText(ALT);

      expect(video.tagName).toBe("VIDEO");
      expect(video.getAttribute("src")).toBe(`${SRC}/rendered`);
      expect(video.getAttribute("poster")).toBe(`${SRC}/preview`);
      expect(video.hasAttribute("controls")).toBe(true);
    });

    it("shows a video's captions through a track", async () => {
      mounted = binding.mountAsset({
        src: SRC,
        info: { ...VIDEO, content: { ...VIDEO.content, captions: { language: "en" } } },
        alt: ALT,
        messages,
      });
      const video = await view().findByLabelText(ALT);
      const track = video.querySelector("track");

      expect(track?.getAttribute("src")).toBe(`${SRC}/captions.vtt`);
      expect(track?.getAttribute("kind")).toBe("captions");
      expect(track?.getAttribute("srclang")).toBe("en");
      expect(track?.getAttribute("label")).toBe("msg:captions");
      expect(track?.hasAttribute("default")).toBe(true);
      // The CDN is another origin, whose track the browser loads only through CORS.
      expect(video.getAttribute("crossorigin")).toBe("anonymous");
    });

    it("adds no track to a video without captions", async () => {
      mounted = binding.mountAsset({
        src: SRC,
        info: { ...VIDEO, content: { ...VIDEO.content, captions: null } },
        alt: ALT,
        messages,
      });
      const video = await view().findByLabelText(ALT);

      expect(video.querySelector("track")).toBeNull();
      expect(video.hasAttribute("crossorigin")).toBe(false);
    });

    it("plays audio from the rendered file", async () => {
      mounted = binding.mountAsset({ src: SRC, info: AUDIO, alt: ALT, messages });
      const controls = await view().findByRole("group", { name: ALT });

      expect(controls.querySelector('[data-cl-part="timeline-play"]')).not.toBeNull();
      expect(mounted.container.querySelector("audio")!.getAttribute("src")).toBe(`${SRC}/rendered`);
    });

    it("shows audio's preview still for want of peaks, and asks for none it hasn't got", async () => {
      for (const still of [preview, null]) {
        const silent = info("audio", { rendered: { kind: "audio" }, preview: still });
        mounted = binding.mountAsset({ src: SRC, info: silent, alt: ALT, messages });
        const track = await waitFor(() => {
          const found = mounted!.container.querySelector('[data-cl-part="timeline-track"]');
          expect(found).not.toBeNull();
          return found!;
        });
        expect(track.querySelector("img")?.getAttribute("src")).toBe(
          still ? `${SRC}/preview` : undefined,
        );
        mounted.unmount();
        mounted = undefined;
      }
    });

    it("moves along the waveform as audio plays without drawing it again", async () => {
      mounted = binding.mountAsset({ src: SRC, info: AUDIO, alt: ALT, messages });
      await waitFor(() => expect(mounted!.container.querySelector("audio")).not.toBeNull());
      const audio = mounted.container.querySelector("audio")!;
      const track = await waitFor(
        () => mounted!.container.querySelector<HTMLElement>('[data-cl-part="timeline-track"]')!,
      );
      const blob = track.querySelector("span")!;
      Object.defineProperty(audio, "duration", { configurable: true, get: () => 100 });
      audio.dispatchEvent(new Event("durationchange"));

      for (const seconds of [25, 60]) {
        audio.currentTime = seconds;
        audio.dispatchEvent(new Event("timeupdate"));
        await waitFor(() =>
          expect(track.style.getPropertyValue("--calmlens-played")).toBe(`${seconds}%`),
        );
      }
      expect(track.querySelector("span")).toBe(blob);
    });

    it("resumes a video beneath a fresh asset URL at its place after its URL expires", async () => {
      const onExpired = mock(async () => FRESH);
      mounted = binding.mountAsset({ src: SRC, info: VIDEO, alt: ALT, messages, onExpired });
      const video = (await view().findByLabelText(ALT)) as HTMLMediaElement;
      video.currentTime = 12;
      video.dispatchEvent(new Event("error"));

      await waitFor(() =>
        expect(view().getByLabelText(ALT).getAttribute("src")).toBe(`${FRESH}/rendered`),
      );
      const fresh = view().getByLabelText(ALT) as HTMLMediaElement;
      fresh.currentTime = 0;
      fresh.dispatchEvent(new Event("loadedmetadata"));
      expect(fresh.currentTime).toBe(12);
    });

    it("links a website's screenshot to its page", async () => {
      mounted = binding.mountAsset({
        src: SRC,
        info: info(
          "website",
          { rendered: { kind: "image", width: 1280, height: 3000 }, preview },
          { externalUrl: "https://example.com/post" },
        ),
        alt: ALT,
        messages,
      });
      const link = await view().findByRole("link", { name: "msg:open example.com" });

      expect((await view().findByRole("img", { name: ALT })).getAttribute("src")).toBe(
        `${SRC}/rendered`,
      );
      expect(link.getAttribute("href")).toBe("https://example.com/post");
    });

    it("shows a text asset's text, escaped, read from its rendered file", async () => {
      mounted = binding.mountAsset({
        src: SRC,
        info: info("plaintext-document", {}),
        alt: ALT,
        messages,
      });

      expect((await view().findByText("hello <b>world</b>")).textContent).toBe(
        "hello <b>world</b>",
      );
      expect(requests).toEqual([`${SRC}/rendered`]);
    });

    it("shows the notice when the CDN refuses a text asset's file", async () => {
      textFor = () => Response.json({ code: "asset/not-available" }, { status: 403 });
      mounted = binding.mountAsset({
        src: SRC,
        info: info("plaintext-document", {}),
        alt: ALT,
        messages,
      });

      expect((await view().findByText(messages.unavailable)).textContent).toBe(
        messages.unavailable,
      );
    });

    it("shows a spreadsheet's sheets from the text it is given", async () => {
      mounted = binding.mountAsset({
        src: SRC,
        info: info("multimedia-document", {
          format: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        }),
        spreadsheet: {
          getText: async () => '# Sheet "Scores"\nRow 1: A=Name | B=Score\nRow 2: A=Ada | B=10\n',
        },
        alt: ALT,
        messages,
      });

      expect((await view().findByRole("cell", { name: "Ada" })).textContent).toBe("Ada");
      expect(requests).toEqual([]);
    });

    it("keeps the placeholder in place to cross-fade when an image loads over the network", async () => {
      let now = 1000;
      const originalNow = performance.now;
      performance.now = () => now;
      try {
        mounted = binding.mountAsset({ src: SRC, info: IMAGE, alt: ALT, messages });
        const image = await view().findByRole("img", { name: ALT });
        const root = mounted.container.querySelector("[data-cl-state]")!;
        expect(root.getAttribute("data-cl-state")).toBe("loading");
        expect(mounted.container.querySelector('img[aria-hidden="true"]')).not.toBeNull();

        now += 200;
        await binding.settleImage(image, "load");

        await waitFor(() => expect(root.getAttribute("data-cl-state")).toBe("loaded"));
        expect(root.hasAttribute("data-cl-instant")).toBe(false);
        expect(mounted.container.querySelector('img[aria-hidden="true"]')).not.toBeNull();
      } finally {
        performance.now = originalNow;
      }
    });

    it("shows a cached image immediately without fading when it loads from cache", async () => {
      let now = 1000;
      const originalNow = performance.now;
      performance.now = () => now;
      try {
        mounted = binding.mountAsset({ src: SRC, info: IMAGE, alt: ALT, messages });
        const image = await view().findByRole("img", { name: ALT });
        const root = mounted.container.querySelector("[data-cl-state]")!;

        now += 10;
        await binding.settleImage(image, "load");

        await waitFor(() => expect(root.getAttribute("data-cl-state")).toBe("loaded"));
        expect(root.hasAttribute("data-cl-instant")).toBe(true);
        expect(mounted.container.querySelector('img[aria-hidden="true"]')).toBeNull();
      } finally {
        performance.now = originalNow;
      }
    });

    it("shows an already-decoded image immediately on mount without waiting for a load event", async () => {
      const completeDescriptor = Object.getOwnPropertyDescriptor(
        HTMLImageElement.prototype,
        "complete",
      );
      const widthDescriptor = Object.getOwnPropertyDescriptor(
        HTMLImageElement.prototype,
        "naturalWidth",
      );
      Object.defineProperty(HTMLImageElement.prototype, "complete", {
        configurable: true,
        get: () => true,
      });
      Object.defineProperty(HTMLImageElement.prototype, "naturalWidth", {
        configurable: true,
        get: () => 640,
      });
      try {
        const onLoad = mock(() => {});
        mounted = binding.mountAsset({ src: SRC, info: IMAGE, alt: ALT, messages, onLoad });
        await view().findByRole("img", { name: ALT });
        const root = mounted.container.querySelector("[data-cl-state]")!;

        await waitFor(() => expect(root.getAttribute("data-cl-state")).toBe("loaded"));
        expect(root.hasAttribute("data-cl-instant")).toBe(true);
        expect(mounted.container.querySelector('img[aria-hidden="true"]')).toBeNull();
        expect(onLoad).toHaveBeenCalledTimes(1);
      } finally {
        if (completeDescriptor) {
          Object.defineProperty(HTMLImageElement.prototype, "complete", completeDescriptor);
        }
        if (widthDescriptor) {
          Object.defineProperty(HTMLImageElement.prototype, "naturalWidth", widthDescriptor);
        }
      }
    });
  });
}

describe("CalmLensAsset availability-change prop updates", () => {
  it("deduplicates consecutive identical availability emissions in React and Vue when src changes", async () => {
    const reactSeen: AssetAvailability[] = [];
    const reactHost = document.body.appendChild(document.createElement("div"));
    const root = createRoot(reactHost);
    const second = `${CDN}/assets/${PROJECT_ID}/sig_second`;
    infoFor = () => Response.json(IMAGE);
    try {
      flushSync(() => {
        root.render(
          createElement(react.CalmLensAsset, {
            src: SRC,
            info: IMAGE,
            alt: ALT,
            messages,
            onAvailabilityChange: (a) => reactSeen.push(a),
          }),
        );
      });
      flushSync(() => {
        root.render(
          createElement(react.CalmLensAsset, {
            src: second,
            alt: "Second",
            messages,
            onAvailabilityChange: (a) => reactSeen.push(a),
          }),
        );
      });
      await within(reactHost).findByRole("img", { name: "Second" });
      await settled();
      expect(reactSeen).toEqual(["available"]);
    } finally {
      flushSync(() => root.unmount());
      reactHost.remove();
    }

    const vueSeen: AssetAvailability[] = [];
    const vueHost = document.body.appendChild(document.createElement("div"));
    const currentSrc = ref(SRC);
    const currentInfo = ref<ViewerAsset | undefined>(IMAGE);
    const app = createApp({
      setup() {
        return () =>
          h(vue.CalmLensAsset, {
            src: currentSrc.value,
            info: currentInfo.value,
            alt: ALT,
            messages,
            onAvailabilityChange: (a: AssetAvailability) => vueSeen.push(a),
          });
      },
    });
    try {
      app.mount(vueHost);
      await within(vueHost).findByRole("img", { name: ALT });
      currentInfo.value = undefined;
      currentSrc.value = second;
      await waitFor(() =>
        expect(within(vueHost).getByRole("img", { name: ALT }).getAttribute("src")).toBe(
          `${second}/rendered`,
        ),
      );
      await settled();
      expect(vueSeen).toEqual(["available"]);
    } finally {
      app.unmount();
      vueHost.remove();
    }
  });
});
