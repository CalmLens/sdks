import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { waitFor, within } from "@testing-library/dom";
import { act, createElement } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { type Component, hydrate, mount, tick, unmount } from "svelte";
import { createApp, createSSRApp, h, nextTick } from "vue";
import { renderToString as renderVue } from "vue/server-renderer";
import "../src/elements";
import * as react from "../src/react";
import * as svelte from "../src/svelte/index.js";
import { renderComposerPreview, type ViewerAsset } from "../src/ui";
import * as vue from "../src/vue";
import { appOf, browser } from "./angular";
import { comment, PROJECT, page, session } from "./comment-fixtures";
import { loadSolid, type SolidVersion } from "./solid";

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
  localStorage.removeItem(`calmlens-comments:${PROJECT}`);
});

/** Parses server HTML into a detached document, to query it as a browser would. */
const parse = (html: string) => {
  const root = document.createElement("div");
  root.innerHTML = html;
  return root;
};

/** Where each library's HTML is in what `serverRender` gives, beside the custom element's at 3. */
const LIBRARIES = [
  ["React", 0],
  ["Vue", 1],
  ["Svelte", 2],
  ["Solid 2", 4],
  ["Solid 1", 5],
  ["Angular", 6],
] as const;

/** Boots an Angular app with a widget over the server's HTML, or in an empty page. */
const showAngular = async (
  name: string,
  target: HTMLElement,
  props: object,
  hydrating: boolean,
) => {
  if (!hydrating) target.append(document.createElement("app-root"));
  // Angular looks for what the server left at the top of the body
  const nodes = [...target.childNodes];
  document.body.prepend(...nodes);
  const app = await browser.bootstrapApplication(appOf(name, { ...props }), {
    providers: hydrating ? [browser.provideClientHydration()] : [],
  });
  target.append(...nodes);
  return () => app.destroy();
};

/** Shows a Solid component in `target`, over the server's HTML when `hydrating`. */
const showSolid = async (
  framework: string,
  name: string,
  target: HTMLElement,
  props: object,
  hydrating: boolean,
): Promise<() => void> => {
  const version = Number(framework.at(-1)) as SolidVersion;
  const { components, core, web } = await loadSolid(version);
  // What Solid's hydration script leaves on a page
  Object.assign(globalThis, { _$HY: { events: [], completed: new WeakSet(), r: {}, fe() {} } });
  const show = () => core.createComponent(components[name], props);
  const stop = hydrating ? web.hydrate(show, target) : web.render(show, target);
  core.flush?.();
  return stop;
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

describe("a thread with no first page", () => {
  const options = { projectId: PROJECT, thread: "article", live: false };
  const html = serverRender({ CalmLensComments: options, CalmLensReviews: options });
  for (const [name, loading] of [
    ["CalmLensComments", '[data-cl-part="comments-content"]'],
    ["CalmLensReviews", '[data-cl-part="reviews-notice"]'],
  ] as const) {
    it(`${name} says it's loading, once, in every framework`, () => {
      for (const [, index] of LIBRARIES) {
        const root = parse(html[name][index]);
        expect(root.querySelectorAll(loading)).toHaveLength(1);
        const shown = [...root.querySelectorAll<HTMLElement>("[data-cl-widget]")].filter(
          (element) => element.style.display !== "none",
        );
        expect(shown).toHaveLength(1);
      }
    });
  }
});

describe("a player that failed before hydration", () => {
  const VIDEO = info("video", {
    rendered: { kind: "video", format: "video/mp4", width: 640, height: 360 },
  });
  const fresh = SRC.replace("sig_grant", "sig_fresh");
  const html = serverRender({ CalmLensAsset: { src: SRC, info: VIDEO } }).CalmLensAsset;

  // Solid shows the custom element, whose player isn't there to fail until it runs.
  for (const [framework, index] of LIBRARIES.slice(0, 3)) {
    it(`${framework} asks for a fresh URL once and resumes where it was`, async () => {
      const target = document.body.appendChild(parse(html[index]));
      const failed = target.querySelector("video") as HTMLVideoElement;
      // The browser fired `error` already: only the element's state still says so.
      Object.defineProperties(failed, {
        error: { value: { code: 2, message: "expired" } },
        readyState: { value: 1 },
        currentTime: { value: 10, writable: true },
        paused: { value: true },
      });
      let refreshes = 0;
      const props = {
        src: SRC,
        info: VIDEO,
        onExpired: async () => {
          refreshes++;
          return fresh;
        },
      };
      let cleanup: () => unknown;
      if (framework === "React") {
        const root = hydrateRoot(target, createElement(react.CalmLensAsset, props));
        cleanup = () => root.unmount();
      } else if (framework === "Vue") {
        const app = createSSRApp({ render: () => h(vue.CalmLensAsset, props) });
        app.mount(target);
        cleanup = () => app.unmount();
      } else {
        const instance = hydrate(svelte.CalmLensAsset as Component<Record<string, unknown>>, {
          target,
          props,
          recover: false,
        });
        cleanup = () => unmount(instance);
      }
      try {
        const player = () => target.querySelector("video") as HTMLVideoElement;
        await waitFor(() => expect(player().getAttribute("src")).toBe(`${fresh}/rendered`));
        expect(refreshes).toBe(1);
        const resumed = player();
        resumed.currentTime = 0;
        resumed.dispatchEvent(new Event("loadedmetadata"));
        expect(resumed.currentTime).toBe(10);
      } finally {
        await cleanup();
        target.remove();
      }
    });
  }
});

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

describe("public widget content", () => {
  const text = "<b>Public & readable</b>";
  const asset = info("plaintext-document", { extractedText: { type: "string", content: text } });
  const token = "private-credential";
  const fixtures = {
    CalmLensImage: { src: SRC, alt: "cat" },
    CalmLensVideo: { src: SRC, stream: false },
    CalmLensAudio: { src: SRC, stream: false },
    CalmLensWaveform: { peaks: [0.2, 0.8], currentTime: 16, duration: 64, label: "A talk" },
    CalmLensFilmstrip: { currentTime: 16, duration: 64, label: "A film" },
    CalmLensCropper: { src: SRC, label: "Your photo" },
    CalmLensPageStrip: { pages: [7, 2], label: "Report" },
    CalmLensAsset: { src: SRC, info: asset },
    CalmLensUploader: { uploaderId: "upload", token, messages: { chooseFile: "Browse" } },
    CalmLensComments: {
      projectId: PROJECT,
      thread: "thread",
      live: false,
      token,
      initialPage: {
        thread: { postCount: 1 },
        posts: [
          { id: "1", author: { name: "Ada" }, status: "published", body: text },
          { id: "2", author: { name: "Ben" }, status: "pending", body: "unpublished" },
        ],
      },
    },
    CalmLensComposer: {
      label: "Your post",
      placeholder: text,
      submitLabel: "Post",
      token,
    },
    CalmLensMediaPicker: {
      projectId: "project",
      token,
      initialPage: { items: [], folders: [{ id: "fldr_album", name: text }], nextCursor: null },
    },
    CalmLensChat: {
      items: [
        { id: "1", text, sentAt: 0 },
        { id: "2", text: "unpublished", status: "held", sentAt: 0 },
        { id: "3", text: "unpublished", covered: true, sentAt: 0 },
      ],
    },
    CalmLensPhotoEditor: {
      photos: [{ id: "1", url: `${SRC}/rendered`, alt: "cat", statusText: text }],
      token,
    },
    CalmLensReportDialog: { open: true, reasons: [{ id: "other", label: text }] },
    CalmLensReviewQueue: {
      initialPage: { items: [{ id: "1", type: "text", text }], nextCursor: null },
    },
    CalmLensText: { src: SRC, asset },
    CalmLensDocument: { src: SRC, asset: DOCUMENT },
    CalmLensSpreadsheet: {
      src: SRC,
      asset,
      text: '# Sheet "Orders"\nRow 1: A=Apples\nRow 2: A=Oranges',
      pageSize: 1,
      messages: { nextRows: "msg:next-rows" },
    },
  };
  type Name = keyof typeof fixtures;
  const output = serverRender(fixtures);

  // Compare the public data, not the markup. Interactive controls replace read-only previews.
  function checkContent(name: Name, root: HTMLElement) {
    const screen = within(root);
    switch (name) {
      case "CalmLensImage":
        expect(screen.getByRole("img", { name: "cat" }).getAttribute("src")).toBe(
          `${SRC}/rendered/@2xl`,
        );
        break;
      case "CalmLensVideo":
        expect(root.querySelector("video")?.src).toBe(`${SRC}/rendered`);
        break;
      case "CalmLensAudio":
        expect(root.querySelector("audio")?.src).toBe(`${SRC}/rendered`);
        expect(root.querySelector('[data-cl-part="timeline-play"]')).not.toBeNull();
        break;
      case "CalmLensWaveform":
      case "CalmLensFilmstrip":
        expect(root.querySelector('[data-cl-part="timeline-times"]')?.textContent).toContain(
          "1:04",
        );
        expect(root.querySelector<HTMLInputElement>("input")?.value).toBe("16");
        break;
      case "CalmLensCropper":
        // No image loads here, so once it runs it says so.
        expect(
          root.querySelector("img")?.src ?? root.querySelector('[data-cl-part="crop-failed"]'),
        ).toBeTruthy();
        break;
      case "CalmLensPageStrip":
        expect(
          screen.getAllByRole("button").map((button) => button.getAttribute("aria-label")),
        ).toEqual(["Show page 7", "Show page 2"]);
        break;
      case "CalmLensUploader":
        expect(screen.getByRole("button", { name: "Browse" }).textContent).toContain("Browse");
        break;
      case "CalmLensDocument":
        expect(screen.getByRole("link").getAttribute("href")).toBe(`${SRC}/rendered`);
        break;
      case "CalmLensSpreadsheet":
        expect(screen.getByRole("cell", { name: "Apples" }).textContent).toBe("Apples");
        expect(root.textContent).not.toContain("Oranges");
        break;
      case "CalmLensComposer": {
        const textarea = root.querySelector("textarea");
        expect(textarea?.getAttribute("placeholder")).toBe(text);
        expect(textarea?.getAttribute("rows")).toBe("3");
        expect(textarea?.getAttribute("style")).toBeNull();
        expect(root.querySelector('[data-cl-part="composer-attach"] svg')).not.toBeNull();
        expect(root.textContent).toContain("Post");
        break;
      }
      default:
        expect(root.textContent).toContain(text);
        expect(root.textContent).not.toContain("unpublished");
    }
  }

  function clientProps(name: Name): Record<string, unknown> {
    if (name === "CalmLensReviewQueue") {
      const load = async () => fixtures[name].initialPage;
      return { ...fixtures[name], load, onDecide() {} };
    }
    if (name !== "CalmLensComments") return fixtures[name];
    return {
      ...fixtures[name],
      fetch: async (url: string) => {
        if (url.endsWith("/sessions/sso")) return Response.json(session());
        return Response.json(page([comment("1", { body: text })], null, [{ postCount: 1 }]));
      },
    };
  }

  function customElement(name: Name, html: string) {
    const kebab = (key: string) => key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
    const tag = kebab(name.replace("CalmLens", "calmlens"));
    const element = document.createElement(tag);
    element.innerHTML = html;
    for (const [key, value] of Object.entries(clientProps(name))) {
      if (key === "initialPage" && name !== "CalmLensReviewQueue") continue;
      if (key === "stream" || key === "live") element.setAttribute(`no-${key}`, "");
      else if (typeof value === "object" || ["text", "fetch", "load", "onDecide"].includes(key))
        Object.assign(element, { [key]: value });
      else element.setAttribute(kebab(key), String(value));
    }
    if (name === "CalmLensMediaPicker")
      Object.assign(element, {
        fetch: async (url: string) =>
          url.includes("/folders")
            ? Response.json({
                items: fixtures[name].initialPage.folders,
                hasMore: false,
                nextCursor: null,
                ancestors: [],
              })
            : Response.json(fixtures[name].initialPage),
      });
    return element;
  }

  async function checkMounted(name: Name, target: HTMLElement) {
    const screen = within(target);
    if (name === "CalmLensText" || name === "CalmLensAsset") await screen.findByText(text);
    if (name === "CalmLensSpreadsheet") await screen.findByRole("cell", { name: "Apples" });
    if (name === "CalmLensDocument") await screen.findByRole("link");
    if (name === "CalmLensComments") {
      await screen.findByRole("combobox");
      expect(screen.getAllByRole("article")).toHaveLength(1);
    }
    if (name === "CalmLensUploader")
      expect((screen.getByRole("button", { name: "Browse" }) as HTMLButtonElement).disabled).toBe(
        false,
      );
    if (name === "CalmLensComposer") {
      expect(screen.getByRole("textbox", { name: "Your post" }).getAttribute("placeholder")).toBe(
        text,
      );
      expect((screen.getByRole("button", { name: "Post" }) as HTMLButtonElement).disabled).toBe(
        false,
      );
    }
    if (name === "CalmLensMediaPicker") await screen.findByRole("button", { name: text });
    checkContent(name, target);
    if (name === "CalmLensSpreadsheet") {
      const next = screen.getByRole("button", { name: fixtures[name].messages.nextRows });
      next.click();
      expect(target.textContent).toContain("Oranges");
      expect(target.textContent).not.toContain("Apples");
      expect(requests).toBe(0);
    }
  }

  for (const name of Object.keys(fixtures) as Name[]) {
    it(`${name} serves public content without credentials in every binding`, () => {
      expect(output[name]).toHaveLength(LIBRARIES.length + 1);
      for (const html of output[name]) {
        expect(html).not.toContain(token);
        checkContent(name, parse(html));
      }
    });

    it(`${name} keeps its public content when the custom element connects`, async () => {
      for (const html of [output[name][3], ""]) {
        const target = document.body.appendChild(customElement(name, html));
        try {
          await checkMounted(name, target);
        } finally {
          target.remove();
        }
      }
    });

    for (const [framework, index] of LIBRARIES) {
      it(`${framework} ${name} preserves server content through hydration and a fresh mount`, async () => {
        const env = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
        const previous = env.IS_REACT_ACT_ENVIRONMENT;
        env.IS_REACT_ACT_ENVIRONMENT = true;
        const errors: unknown[] = [];
        const warn = spyOn(console, "warn");
        const error = spyOn(console, "error");
        try {
          for (const hydrating of [true, false]) {
            const target = document.body.appendChild(parse(hydrating ? output[name][index] : ""));
            const props = clientProps(name);
            let cleanup: (() => void | Promise<void>) | undefined;
            try {
              if (framework === "React") {
                const { [name]: Widget } = react;
                const element = createElement(Widget as never, props);
                await act(async () => {
                  const app = hydrating
                    ? hydrateRoot(target, element, { onRecoverableError: (e) => errors.push(e) })
                    : createRoot(target);
                  cleanup = async () => {
                    await act(() => app.unmount());
                  };
                  if (!hydrating) app.render(element);
                });
              } else if (framework === "Vue") {
                const { [name]: Widget } = vue;
                const app = (hydrating ? createSSRApp : createApp)({
                  render: () => h(Widget as never, props),
                });
                cleanup = () => app.unmount();
                app.mount(target);
                await nextTick();
              } else if (framework === "Angular") {
                const served = target.querySelector("[data-cl-widget], app-root > * > *");
                cleanup = await showAngular(name, target, props, hydrating);
                if (hydrating) expect(served?.isConnected).toBe(true);
              } else if (framework !== "Svelte") {
                const served = target.firstElementChild;
                cleanup = await showSolid(framework, name, target, props, hydrating);
                if (hydrating) expect(target.firstElementChild).toBe(served);
              } else {
                const { [name]: Widget } = svelte;
                const component = Widget as Component<Record<string, unknown>>;
                const instance = hydrating
                  ? hydrate(component, { target, props, recover: false })
                  : mount(component, { target, props });
                cleanup = () => unmount(instance);
                await tick();
              }
              await checkMounted(name, target);
            } finally {
              await cleanup?.();
              target.remove();
            }
          }
          // Frameworks can log attribute mismatches without throwing or recovering.
          for (const args of [...warn.mock.calls, ...error.mock.calls]) {
            if (/hydrat|mismatch/i.test(String(args[0]))) errors.push(args[0]);
          }
          expect(errors).toEqual([]);
        } finally {
          env.IS_REACT_ACT_ENVIRONMENT = previous;
          warn.mockRestore();
          error.mockRestore();
        }
      });
    }
  }

  it("CalmLensComposer server preview matches rows and omits attach control when disabled", () => {
    const withRows = parse(renderComposerPreview({ rows: 3 }));
    expect(withRows.querySelector("textarea")?.getAttribute("rows")).toBe("3");
    expect(withRows.querySelector("textarea")?.getAttribute("style")).toBeNull();
    expect(withRows.querySelector('[data-cl-part="composer-attach"] svg')).not.toBeNull();

    const withoutAttach = parse(renderComposerPreview({ rows: 2, attachments: false }));
    expect(withoutAttach.querySelector("textarea")?.getAttribute("style")).toBeNull();
    expect(withoutAttach.querySelector('[data-cl-part="composer-attach"]')).toBeNull();
  });
});
