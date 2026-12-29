import { describe, expect, it } from "bun:test";
import { CalmLensConnection, resolveConnectionOptions } from "../src/client/CalmLensConnection";
import { es } from "../src/locales";
import {
  canResizeImage,
  computeResizedDimensions,
  MAX_RESIZE_CANVAS_PIXELS,
} from "../src/ui/BrowserResize";
import { mountFloatingOverlay } from "../src/ui/FloatingOverlay";
import { applyMentionReplacement, findMentionQuery } from "../src/ui/MentionMenu";
import {
  clearResumableRecord,
  loadResumableRecord,
  type ResumableUploadStorage,
  saveResumableRecord,
  uploadFingerprint,
} from "../src/ui/ResumableUpload";
import { isSafeLinkUrl, parseRichText } from "../src/ui/RichTextParse";
import { clampThumbnailLeft, handleVideoShortcut, mountVideoChrome } from "../src/ui/VideoControls";
import { computeVirtualGridRange, computeVirtualRange } from "../src/ui/VirtualWindow";
import { findThumbnailCue, parseVttThumbnails } from "../src/ui/VttThumbnails";

const createMemoryStorage = (): ResumableUploadStorage & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
};

describe("ResumableUpload", () => {
  it("fingerprints, saves, loads, prunes expired/corrupt records, and clears safely", () => {
    const storage = createMemoryStorage();
    const opt = { storage, keyPrefix: "test:", ttlMs: 10_000 };
    const fp = uploadFingerprint("upl_123", {
      name: "video.mp4",
      type: "video/mp4",
      size: 12_345_678,
      lastModified: 1_700_000_000_000,
    });
    expect(fp).toBe("upl_123|12345678|1700000000000|video/mp4|video.mp4");

    saveResumableRecord(
      opt,
      fp,
      {
        assetId: "asset_abc",
        idempotencyKey: "idem_1",
        token: "clct_tok",
        partSizeBytes: 5 * 1024 * 1024,
        totalSize: 12_345_678,
      },
      1000,
    );
    expect(loadResumableRecord(opt, fp, 5000)).toEqual({
      assetId: "asset_abc",
      idempotencyKey: "idem_1",
      token: "clct_tok",
      partSizeBytes: 5 * 1024 * 1024,
      totalSize: 12_345_678,
      expiresAt: 11_000,
    });

    // Expired entry is pruned.
    expect(loadResumableRecord(opt, fp, 11_000)).toBeUndefined();
    expect(storage.data.size).toBe(0);

    // Corrupt JSON is pruned without throwing.
    storage.setItem(`test:${fp}`, "{not-json");
    expect(loadResumableRecord(opt, fp, 2000)).toBeUndefined();
    expect(storage.data.size).toBe(0);

    // Throwing storage is swallowed safely.
    const broken: ResumableUploadStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    expect(() =>
      saveResumableRecord(
        { storage: broken },
        fp,
        { assetId: "a", idempotencyKey: "k", partSizeBytes: 1, totalSize: 2 },
        1000,
      ),
    ).not.toThrow();
    expect(loadResumableRecord({ storage: broken }, fp, 1000)).toBeUndefined();
    expect(() => clearResumableRecord({ storage: broken }, fp)).not.toThrow();
  });

  it("resumes submitInParts from partsReceived and falls back to part 1 on failure", async () => {
    const partSize = 5 * 1024 * 1024;
    const bytes = new Uint8Array(partSize * 3);
    const seenParts: number[] = [];
    let completedCalled = 0;
    let resumeFailedCalled = 0;
    let sessionCreated = 0;

    const fakeFetch = async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("/parts")) {
        const partNumber = Number(new URL(url).searchParams.get("partNumber"));
        seenParts.push(partNumber);
        return new Response(
          JSON.stringify({
            id: "asset_saved",
            classification: { status: "queued" },
            upload: {
              status: partNumber === 3 ? "completed" : "uploading",
              partsReceived: partNumber,
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("unexpected", { status: 500 });
    };

    const connection = new CalmLensConnection(
      resolveConnectionOptions({
        baseUrl: "https://api.example.com/v1",
        partSizeBytes: partSize,
        fetch: fakeFetch as typeof fetch,
      }),
    );

    const resumed = (await connection.submitInParts(
      "/uploaders/upl_1/assets",
      {
        name: "big.bin",
        content: { uint8Array: bytes, type: "application/octet-stream" },
      } as any,
      false,
      {
        partPath: (assetId) => `/uploaders/upl_1/assets/${assetId}/parts`,
        resumeFrom: { assetId: "asset_saved", idempotencyKey: "saved-key" },
        onCompleted: () => {
          completedCalled += 1;
        },
        onSessionCreated: () => {
          sessionCreated += 1;
        },
        retrieve: async () => ({
          id: "asset_saved",
          classification: { status: "queued" },
          upload: { status: "uploading", partsReceived: 2 },
        }),
      },
    )) as { id: string; upload: { status: string } };

    expect(resumed.id).toBe("asset_saved");
    expect(resumed.upload.status).toBe("completed");
    expect(seenParts).toEqual([3]);
    expect(completedCalled).toBe(1);
    expect(sessionCreated).toBe(0);

    // Fallback to fresh part 1 when resume check throws (e.g. 404/expired).
    const fallbackParts: number[] = [];
    const fallbackFetch = async (input: string | URL | Request) => {
      const url = String(input);
      const partNumber = Number(new URL(url).searchParams.get("partNumber") || "1");
      fallbackParts.push(partNumber);
      return new Response(
        JSON.stringify({
          id: "asset_fresh",
          classification: { status: "queued" },
          upload: {
            status: partNumber === 3 ? "completed" : "uploading",
            partsReceived: partNumber,
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };
    const fallbackConn = new CalmLensConnection(
      resolveConnectionOptions({
        baseUrl: "https://api.example.com/v1",
        partSizeBytes: partSize,
        fetch: fallbackFetch as typeof fetch,
      }),
    );
    const fresh = (await fallbackConn.submitInParts(
      "/uploaders/upl_1/assets",
      {
        name: "big.bin",
        content: { uint8Array: bytes, type: "application/octet-stream" },
      } as any,
      false,
      {
        partPath: (assetId) => `/uploaders/upl_1/assets/${assetId}/parts`,
        resumeFrom: { assetId: "asset_gone", idempotencyKey: "old-key" },
        onResumeFailed: () => {
          resumeFailedCalled += 1;
        },
        onSessionCreated: () => {
          sessionCreated += 1;
        },
        retrieve: async () => {
          throw new Error("404 not found");
        },
      },
    )) as { id: string };

    expect(fresh.id).toBe("asset_fresh");
    expect(resumeFailedCalled).toBe(1);
    expect(sessionCreated).toBe(1);
    expect(fallbackParts).toEqual([1, 2, 3]);
  });
});

describe("BrowserResize", () => {
  it("skips animated GIFs and SVGs", () => {
    expect(canResizeImage({ type: "image/jpeg" })).toBe(true);
    expect(canResizeImage({ type: "image/png" })).toBe(true);
    expect(canResizeImage({ type: "image/webp" })).toBe(true);
    expect(canResizeImage({ type: "image/gif" })).toBe(false);
    expect(canResizeImage({ type: "image/svg+xml" })).toBe(false);
    expect(canResizeImage({ type: "video/mp4" })).toBe(false);
  });

  it("preserves aspect ratio, never upscales, and clamps to MAX_RESIZE_CANVAS_PIXELS", () => {
    expect(computeResizedDimensions(4000, 2000, { maxWidth: 1000 })).toEqual({
      width: 1000,
      height: 500,
      resized: true,
    });
    expect(computeResizedDimensions(2000, 4000, { maxWidth: 1500, maxHeight: 1000 })).toEqual({
      width: 500,
      height: 1000,
      resized: true,
    });
    // Never upscales smaller images.
    expect(computeResizedDimensions(400, 300, { maxWidth: 2000, maxHeight: 2000 })).toEqual({
      width: 400,
      height: 300,
      resized: false,
    });
    const clamped = computeResizedDimensions(8000, 4000, {});
    expect(clamped.resized).toBe(true);
    expect(clamped.width * clamped.height).toBeLessThanOrEqual(MAX_RESIZE_CANVAS_PIXELS);
  });
});

describe("RichText and MentionMenu", () => {
  it("parses Markdown blocks, inline tokens, autolinks, mentions, and strips unsafe URLs", () => {
    expect(isSafeLinkUrl("https://example.com/a")).toBe("https://example.com/a");
    expect(isSafeLinkUrl("mailto:hi@example.com")).toBe("mailto:hi@example.com");
    expect(isSafeLinkUrl("/profile/ada")).toBe("/profile/ada");
    expect(isSafeLinkUrl("javascript:alert(1)")).toBeUndefined();
    expect(isSafeLinkUrl("data:text/html,<script>alert(1)</script>")).toBeUndefined();
    expect(isSafeLinkUrl("//evil.example")).toBeUndefined();

    const blocks = parseRichText(
      [
        "Hello **bold** *italic* `code` ~~gone~~ @ada.lovelace!",
        "Check https://example.com/docs.",
        "[bad](javascript:alert(1)) and <script>alert(1)</script>",
        "",
        "> quoted line",
        "",
        "```ts",
        "const x = 1;",
        "```",
      ].join("\n"),
    );

    expect(blocks[0]?.type).toBe("paragraph");
    const firstInlines = blocks[0]?.type === "paragraph" ? blocks[0].children : [];
    expect(firstInlines.some((n) => n.type === "bold")).toBe(true);
    expect(firstInlines.some((n) => n.type === "italic")).toBe(true);
    expect(firstInlines.some((n) => n.type === "code" && n.value === "code")).toBe(true);
    expect(firstInlines.some((n) => n.type === "strike")).toBe(true);
    expect(firstInlines.some((n) => n.type === "mention" && n.handle === "ada.lovelace")).toBe(
      true,
    );
    // Autolink strips trailing period.
    expect(
      firstInlines.some((n) => n.type === "link" && n.href === "https://example.com/docs"),
    ).toBe(true);
    // Unsafe markdown link becomes plain text, raw HTML stays text.
    expect(
      firstInlines.some((n) => n.type === "link" && n.href.toLowerCase().includes("javascript")),
    ).toBe(false);
    expect(
      firstInlines.some((n) => n.type === "text" && n.value.includes("<script>alert(1)</script>")),
    ).toBe(true);

    expect(blocks[1]).toEqual({
      type: "blockquote",
      blocks: [{ type: "paragraph", children: [{ type: "text", value: "quoted line" }] }],
    });
    expect(blocks[2]).toEqual({
      type: "code",
      language: "ts",
      value: "const x = 1;",
    });
  });

  it("finds mention queries and applies replacements accurately", () => {
    const range = findMentionQuery("Thanks @al", 10);
    expect(range).toEqual({ start: 7, end: 10, query: "al" });
    expect(findMentionQuery("email@example.com", 17)).toBeNull();
    expect(findMentionQuery("hi @", 4)).toEqual({ start: 3, end: 4, query: "" });
    expect(applyMentionReplacement("Thanks @al!", range!, "alice")).toEqual({
      text: "Thanks @alice !",
      caret: 14,
    });
  });
});

describe("VttThumbnails and VideoControls", () => {
  it("parses HH:MM:SS.mmm, MM:SS.mmm, #xywh sprites, relative URLs, and filters unsafe URLs", () => {
    const vtt = [
      "WEBVTT",
      "",
      "NOTE ignore me",
      "",
      "00:00.000 --> 00:05.500",
      "thumbs/sprite.jpg#xywh=0,0,160,90",
      "",
      "01:02:03.250 --> 01:02:10.000",
      "thumbs/sprite.jpg#xywh=160,90,160,90",
      "",
      "00:05.500 --> 00:10.000",
      "javascript:alert(1)",
    ].join("\n");

    const cues = parseVttThumbnails(vtt, "https://cdn.example.com/v1/assets/1/vtt");
    expect(cues).toEqual([
      {
        start: 0,
        end: 5.5,
        url: "https://cdn.example.com/v1/assets/1/thumbs/sprite.jpg",
        x: 0,
        y: 0,
        width: 160,
        height: 90,
      },
      {
        start: 3723.25,
        end: 3730,
        url: "https://cdn.example.com/v1/assets/1/thumbs/sprite.jpg",
        x: 160,
        y: 90,
        width: 160,
        height: 90,
      },
    ]);
    expect(findThumbnailCue(cues, 2.5)).toBe(cues[0]);
    expect(findThumbnailCue(cues, 3725)).toBe(cues[1]);
    expect(findThumbnailCue(cues, 20)).toBeUndefined();
  });

  it("handles video keyboard shortcuts and ignores editable targets", () => {
    let playCalls = 0;
    let pauseCalls = 0;
    const video = {
      paused: true,
      muted: false,
      volume: 0.5,
      currentTime: 20,
      duration: 100,
      textTracks: [{ mode: "hidden" }],
      play: () => {
        playCalls += 1;
        video.paused = false;
      },
      pause: () => {
        pauseCalls += 1;
        video.paused = true;
      },
    } as unknown as HTMLVideoElement;

    const makeKey = (key: string, target: unknown = {}) => {
      let prevented = false;
      const ev = {
        key,
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        target,
        preventDefault: () => {
          prevented = true;
        },
      } as unknown as KeyboardEvent;
      return { ev, wasPrevented: () => prevented };
    };

    const space = makeKey(" ");
    expect(handleVideoShortcut(space.ev, video)).toBe(true);
    expect(playCalls).toBe(1);
    expect(space.wasPrevented()).toBe(true);

    expect(handleVideoShortcut(makeKey("k").ev, video)).toBe(true);
    expect(pauseCalls).toBe(1);

    expect(handleVideoShortcut(makeKey("m").ev, video)).toBe(true);
    expect(video.muted).toBe(true);

    expect(handleVideoShortcut(makeKey("ArrowLeft").ev, video)).toBe(true);
    expect(video.currentTime).toBe(15);
    expect(handleVideoShortcut(makeKey("j").ev, video)).toBe(true);
    expect(video.currentTime).toBe(5);
    expect(handleVideoShortcut(makeKey("ArrowRight").ev, video)).toBe(true);
    expect(video.currentTime).toBe(10);
    expect(handleVideoShortcut(makeKey("l").ev, video)).toBe(true);
    expect(video.currentTime).toBe(20);

    expect(handleVideoShortcut(makeKey("ArrowUp").ev, video)).toBe(true);
    expect(video.volume).toBeCloseTo(0.6, 5);
    expect(video.muted).toBe(false);
    expect(handleVideoShortcut(makeKey("ArrowDown").ev, video)).toBe(true);
    expect(video.volume).toBeCloseTo(0.5, 5);

    expect(handleVideoShortcut(makeKey("5").ev, video)).toBe(true);
    expect(video.currentTime).toBe(50);

    expect(handleVideoShortcut(makeKey("c").ev, video)).toBe(true);
    expect(video.textTracks[0]!.mode).toBe("showing");

    // Ignores editable elements.
    expect(handleVideoShortcut(makeKey("k", { tagName: "INPUT" }).ev, video)).toBe(false);
    expect(handleVideoShortcut(makeKey(" ", { isContentEditable: true }).ev, video)).toBe(false);
  });
});

describe("VirtualWindow", () => {
  it("passes through lists below threshold and windows larger lists with spacers", () => {
    expect(
      computeVirtualRange({
        totalCount: 40,
        itemSize: 72,
        viewportSize: 500,
        scrollOffset: 0,
        threshold: 60,
      }),
    ).toEqual({
      start: 0,
      end: 40,
      paddingStart: 0,
      paddingEnd: 0,
      virtualized: false,
    });

    const mid = computeVirtualRange({
      totalCount: 500,
      itemSize: 50,
      viewportSize: 400,
      scrollOffset: 5000,
      overscan: 2,
      threshold: 60,
    });
    expect(mid.virtualized).toBe(true);
    expect(mid.start).toBe(98);
    expect(mid.end).toBe(110);
    expect(mid.paddingStart).toBe(98 * 50);
    expect(mid.paddingEnd).toBe((500 - 110) * 50);
  });

  it("aligns multi-column grid ranges to row boundaries", () => {
    expect(
      computeVirtualGridRange({
        totalCount: 50,
        columns: 4,
        rowSize: 160,
        viewportSize: 480,
        scrollOffset: 0,
        threshold: 80,
      }),
    ).toEqual({
      start: 0,
      end: 50,
      paddingStart: 0,
      paddingEnd: 0,
      virtualized: false,
    });

    const grid = computeVirtualGridRange({
      totalCount: 202,
      columns: 4,
      rowSize: 100,
      viewportSize: 300,
      scrollOffset: 1000,
      overscan: 1,
      threshold: 80,
    });
    expect(grid.virtualized).toBe(true);
    expect(grid.start).toBe(9 * 4);
    expect(grid.end).toBe(14 * 4);
    expect(grid.paddingStart).toBe(900);
    expect(grid.paddingEnd).toBe((51 - 14) * 100);
  });
});

const createTestElement = (tag: string) => {
  const attrs = new Map<string, string>();
  const children: any[] = [];
  const listeners = new Map<string, Set<(event: any) => void>>();
  let text = "";
  const style: Record<string, string> = {};
  const node: any = {
    tagName: tag.toUpperCase(),
    isConnected: true,
    hidden: false,
    tabIndex: -1,
    style,
    title: "",
    value: "",
    setAttribute: (name: string, value: string) => attrs.set(name, value),
    getAttribute: (name: string) => attrs.get(name) ?? null,
    hasAttribute: (name: string) => attrs.has(name),
    removeAttribute: (name: string) => attrs.delete(name),
    append: (...nodes: any[]) => children.push(...nodes),
    replaceChildren: (...nodes: any[]) => {
      children.length = 0;
      children.push(...nodes);
      text = "";
    },
    remove: () => {
      node.isConnected = false;
    },
    addEventListener: (type: string, fn: (event: any) => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener: (type: string, fn: (event: any) => void) => {
      listeners.get(type)?.delete(fn);
    },
    dispatch: (type: string, event: any = {}) => {
      for (const fn of listeners.get(type) ?? []) fn(event);
    },
    getBoundingClientRect: () => ({
      left: 0,
      top: 0,
      right: 120,
      bottom: 40,
      width: 120,
      height: 40,
    }),
    get children() {
      return children;
    },
    get textContent() {
      return text;
    },
    set textContent(next: string) {
      text = next;
    },
    get attributes() {
      return attrs;
    },
  };
  return node;
};

describe("FloatingOverlay and VideoControls polish", () => {
  it("clamps VTT hover thumbnails inside container bounds", () => {
    expect(clampThumbnailLeft(0, 400, 160)).toBe(80);
    expect(clampThumbnailLeft(0.5, 400, 160)).toBe(200);
    expect(clampThumbnailLeft(1, 400, 160)).toBe(320);
    // Scrubber inset by 40px inside a 500px video frame.
    expect(clampThumbnailLeft(0, 420, 160, 40, 500)).toBe(40);
    expect(clampThumbnailLeft(1, 420, 160, 40, 500)).toBe(380);
  });

  it("mounts and tears down FloatingOverlay with popover=manual and degrades gracefully", () => {
    const anchor = createTestElement("button");
    const panel = createTestElement("div");
    let showCalls = 0;
    let hideCalls = 0;
    panel.showPopover = () => {
      showCalls += 1;
    };
    panel.hidePopover = () => {
      hideCalls += 1;
    };
    panel.style.left = "42px";
    panel.style.top = "24px";

    const stop = mountFloatingOverlay(
      anchor as unknown as Element,
      panel as unknown as HTMLElement,
    );
    expect(panel.getAttribute("popover")).toBe("manual");
    expect(showCalls).toBe(1);
    stop();
    expect(hideCalls).toBe(1);
    expect(panel.style.left).toBe("");
    expect(panel.style.top).toBe("");

    // Without showPopover/hidePopover, still returns a working cleanup.
    const plain = createTestElement("div");
    plain.style.left = "10px";
    const stopPlain = mountFloatingOverlay(
      anchor as unknown as Element,
      plain as unknown as HTMLElement,
    );
    expect(plain.hasAttribute("popover")).toBe(false);
    stopPlain();
    expect(plain.style.left).toBe("");
  });

  it("renders Icons.ts SVGs and localized labels in mountVideoChrome", () => {
    const prevDoc = globalThis.document;
    const fakeDoc = {
      fullscreenElement: null,
      createElement: (tag: string) => createTestElement(tag),
      createElementNS: (_ns: string, tag: string) => createTestElement(tag),
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    (globalThis as any).document = fakeDoc;
    try {
      const container = createTestElement("div");
      const video = createTestElement("video");
      video.ownerDocument = fakeDoc;
      video.paused = true;
      video.muted = false;
      video.volume = 1;
      video.duration = 120;
      video.currentTime = 30;
      video.playbackRate = 1;
      video.buffered = { length: 0, end: () => 0 };
      video.textTracks = [{ mode: "hidden" }];

      const chrome = mountVideoChrome(video as unknown as HTMLVideoElement, {
        container: container as unknown as HTMLElement,
        locale: es,
      });

      const bar = container.children.find(
        (child: any) => child.getAttribute("data-cl-part") === "video-controls",
      );
      const byPart = (part: string) =>
        bar.children.find((child: any) => child.getAttribute("data-cl-part") === part);

      const playBtn = byPart("video-play");
      const muteBtn = byPart("video-mute");
      const captionsBtn = byPart("video-captions");
      const fullscreenBtn = byPart("video-fullscreen");

      // Icons render as SVG elements instead of raw English text.
      expect(playBtn.children[0].tagName).toBe("SVG");
      expect(muteBtn.children[0].tagName).toBe("SVG");
      expect(captionsBtn.children[0].tagName).toBe("SVG");
      expect(fullscreenBtn.children[0].tagName).toBe("SVG");

      // Labels use the Spanish locale pack.
      expect(playBtn.getAttribute("aria-label")).toBe(es.uploader!.play!);
      const initialPlayPath = playBtn.children[0].children[0].getAttribute("d");
      const initialMutePath = muteBtn.children[0].children[0].getAttribute("d");

      // Playing & muting swap both SVG icons and localized aria-labels.
      video.paused = false;
      video.muted = true;
      video.dispatch("play");
      video.dispatch("volumechange");
      expect(playBtn.getAttribute("aria-label")).toBe(es.uploader!.pause!);
      expect(playBtn.children[0].children[0].getAttribute("d")).not.toBe(initialPlayPath);
      expect(muteBtn.getAttribute("aria-label")).toBe(es.uploader!.unmute!);
      expect(muteBtn.children[0].children[0].getAttribute("d")).not.toBe(initialMutePath);

      chrome.destroy();
      expect(container.getAttribute("data-cl-part")).toBe("video-frame");
    } finally {
      (globalThis as any).document = prevDoc;
    }
  });
});
