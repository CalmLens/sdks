import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { within } from "@testing-library/dom";
import { createElement } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { hydrate, unmount } from "svelte";
import { createSSRApp, h } from "vue";
import { renderToString as renderVue } from "vue/server-renderer";
import * as react from "../src/react";
import * as svelte from "../src/svelte/index.js";
import type { ViewerAsset } from "../src/ui";
import * as vue from "../src/vue";

// Server rendering: with the info passed, the first HTML holds the real element and requests
// nothing; without it, a sized box.

const SRC = "https://cdn.calmlens.com/v1/assets/proj_8fK2mQx7Lp4NvB3tRz9Y/sig_grant";
const preview = { width: 600, height: 800, thumbhash: null, averageColor: null };
const info = (type: string, content: NonNullable<ViewerAsset["content"]>): ViewerAsset => ({
  id: "asset-1",
  projectId: "proj_8fK2mQx7Lp4NvB3tRz9Y",
  type,
  externalUrl: null,
  availability: "available",
  content: { format: null, hls: null, preview: null, rendered: null, ...content },
});
const IMAGE = info("image", { rendered: { kind: "image", width: 4, height: 3 }, preview });
const DOCUMENT = info("multimedia-document", { rendered: { kind: "pdf" }, preview });

let requests = 0;
const originalFetch = globalThis.fetch;
beforeEach(() => {
  requests = 0;
  globalThis.fetch = (async () => {
    requests++;
    return new Response("{}");
  }) as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

/** Parses server HTML into a detached document, to query it as a browser would. */
const parse = (html: string) => {
  const root = document.createElement("div");
  root.innerHTML = html;
  return root;
};

const renderers = [
  {
    name: "React",
    render: async (props: object) =>
      renderToString(createElement(react.CalmLensAsset, { ...props, unstyled: true })),
  },
  {
    name: "Vue",
    render: (props: object) =>
      renderVue(createSSRApp({ render: () => h(vue.CalmLensAsset, props) })),
  },
];

for (const { name, render } of renderers) {
  describe(`${name} server rendering`, () => {
    it("renders the image itself when the info is passed, requesting nothing", async () => {
      const root = parse(await render({ src: SRC, info: IMAGE, alt: "A cat" }));

      expect(root.querySelector('img[alt="A cat"]')?.getAttribute("src")).toBe(`${SRC}/rendered`);
      expect(requests).toBe(0);
    });

    it("renders a document's first page and a link that opens it until the viewer loads", async () => {
      const root = parse(
        await render({
          src: SRC,
          info: DOCUMENT,
          alt: "Report",
          messages: { openDocument: "Open" },
        }),
      );

      expect(root.querySelector('img[alt="Report"]')?.getAttribute("src")).toBe(`${SRC}/preview`);
      expect(root.querySelector("a")?.getAttribute("href")).toBe(`${SRC}/rendered`);
    });

    it("reads no info on the server when it isn't passed", async () => {
      const root = parse(await render({ src: SRC, alt: "A cat" }));

      expect(root.querySelector("img[alt]")).toBeNull();
      expect(requests).toBe(0);
    });
  });
}

function serverRender(fixtures: Record<string, unknown>) {
  const result = Bun.spawnSync({
    cmd: [process.execPath, "run", "./server-render.ts"],
    cwd: import.meta.dir,
    stdin: Buffer.from(JSON.stringify(fixtures)),
    stdout: "pipe",
    stderr: "pipe",
  });
  if (result.exitCode) throw Error(result.stderr.toString());
  return JSON.parse(result.stdout.toString());
}

it("renders public content across React, Vue, Svelte and plain HTML without browser APIs", () => {
  const text = "<b>Public & readable</b>";
  const asset = info("plaintext-document", { extractedText: { type: "string", content: text } });
  const token = "private-credential";
  const fixtures = {
    CalmLensImage: { src: SRC, alt: "cat" },
    CalmLensVideo: { src: SRC, stream: false },
    CalmLensAsset: { src: SRC, info: asset },
    CalmLensUploader: { uploaderId: "upload", token, messages: { chooseFile: "Browse" } },
    CalmLensComments: {
      project: "project",
      thread: "thread",
      token,
      initialPage: {
        thread: { commentCount: 1 },
        comments: [
          { id: "1", author: { name: "Ada" }, status: "published", body: text },
          { id: "2", author: { name: "Ben" }, status: "pending", body: "unpublished" },
        ],
      },
    },
    CalmLensMediaPicker: {
      project: "project",
      token,
      initialPage: { items: [{ name: text }], folders: [], nextCursor: null },
    },
    CalmLensTextViewer: { src: SRC, asset },
    CalmLensDocumentViewer: { src: SRC, asset: DOCUMENT },
    CalmLensSpreadsheetViewer: {
      src: SRC,
      asset,
      text: '# Sheet "Orders"\nRow 1: A=Apples\nRow 2: A=Oranges',
      pageSize: 1,
    },
  };
  const output = serverRender(fixtures);
  for (const name of Object.keys(fixtures)) {
    expect(output[name]).toHaveLength(4);
    for (const html of output[name]) {
      expect(html).not.toContain(token);
      const root = parse(html);
      switch (name) {
        case "CalmLensImage":
          expect(root.querySelector("img")?.alt).toBe("cat");
          break;
        case "CalmLensVideo":
          expect(root.querySelector("video")?.src).toContain(SRC);
          break;
        case "CalmLensUploader":
          expect(root.textContent).toContain("Browse");
          break;
        case "CalmLensDocumentViewer":
          expect(root.querySelector("a")?.href).toBe(`${SRC}/rendered`);
          break;
        case "CalmLensSpreadsheetViewer":
          expect(root.textContent).toContain("Apples");
          expect(root.textContent).not.toContain("Oranges");
          break;
        default:
          expect(root.textContent, name).toContain(text);
          expect(root.textContent).not.toContain("unpublished");
      }
    }
  }
});

it("hydrates a paged spreadsheet and lets the reader advance without a request", async () => {
  const props = {
    src: SRC,
    asset: info("spreadsheet", {}),
    text: '# Sheet "Orders"\nRow 1: A=Apples\nRow 2: A=Oranges',
    pageSize: 1,
    messages: { nextRows: "msg:next-rows" },
  };
  const html = serverRender({ CalmLensSpreadsheetViewer: props }).CalmLensSpreadsheetViewer;
  const errors: unknown[] = [];
  const mounts = [
    (target: HTMLElement) => {
      const app = hydrateRoot(
        target,
        createElement(react.CalmLensSpreadsheetViewer, { ...props, unstyled: true }),
        { onRecoverableError: (e) => errors.push(e) },
      );
      return () => app.unmount();
    },
    (target: HTMLElement) => {
      const app = createSSRApp({ render: () => h(vue.CalmLensSpreadsheetViewer, props) });
      app.mount(target);
      return () => app.unmount();
    },
    (target: HTMLElement) => {
      const component = hydrate(svelte.CalmLensSpreadsheetViewer, {
        target,
        props,
        recover: false,
      });
      return () => unmount(component);
    },
  ];
  for (const [index, mount] of mounts.entries()) {
    const target = document.body.appendChild(parse(html[index]));
    const clean = mount(target);
    try {
      const next = await within(target).findByRole("button", { name: props.messages.nextRows });
      next.click();
      expect(target.textContent).toContain("Oranges");
      expect(target.textContent).not.toContain("Apples");
    } finally {
      await clean();
      target.remove();
    }
  }
  expect(errors).toEqual([]);
  expect(requests).toBe(0);
});
