import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  mock,
  onTestFinished,
} from "bun:test";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { createElement, StrictMode } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { CalmLensSpreadsheet } from "../src/react";
import { enablePdf, type ViewerAsset } from "../src/ui";
import { resetMissingLibraryWarnings } from "../src/ui/MediaLibraries";
import { makePdf } from "./pdf-fixture";
import { type MountedViewer, VIEWER_BINDINGS } from "./viewer-bindings";

const PROJECT_ID = "proj_8fK2mQx7Lp4NvB3tRz9Y";
const CDN = "https://cdn.calmlens.com/v1";
const publicUrl = (resource: string) => `${CDN}/assets/${PROJECT_ID}/a1/${resource}`;

/** Messages replaced with markers, so tests find controls without depending on the wording. */
const messages = {
  loading: "msg:loading",
  retry: "msg:retry",
  textFailed: "msg:text-failed",
  documentFailed: "msg:document-failed",
  openDocument: "msg:open-document",
  previousPage: "msg:previous-page",
  nextPage: "msg:next-page",
  pageNumber: "msg:page",
  pageStatus: "msg:page {page}/{count}",
  zoomIn: "msg:zoom-in",
  zoomOut: "msg:zoom-out",
  fitWidth: "msg:fit",
  zoomLevel: "{percent}",
  sheets: "msg:sheets",
  hiddenSheet: "msg:hidden {name}",
  previousRows: "msg:previous-rows",
  nextRows: "msg:next-rows",
  rowRange: "{from}-{to}/{count}",
};

const asset = (
  overrides: Partial<ViewerAsset> & { content?: ViewerAsset["content"] },
): ViewerAsset => ({
  id: "a1",
  projectId: PROJECT_ID,
  type: "plaintext-document",
  ...overrides,
});

/** The signed asset URL a viewer starts with, and the fresh ones `onExpired` returns: `sig_1`, … */
const SIGNED = "https://signed.example/sig_0";
const refresher = () => {
  let count = 0;
  return mock(async () => `https://signed.example/sig_${++count}`);
};

/** Serves `fetch` from `respond`, recording each URL fetched. */
const serve = (respond: (url: string) => Response | Promise<Response>) => {
  const fetched: string[] = [];
  globalThis.fetch = mock(async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    fetched.push(url);
    return respond(url);
  }) as unknown as typeof fetch;
  return fetched;
};

const browserFetch = globalThis.fetch;
let mounted: MountedViewer | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  globalThis.fetch = browserFetch;
});

// happy-dom has no 2D canvas, so pdf.js draws into a context that accepts every call.
const getContext = HTMLCanvasElement.prototype.getContext;
beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) {
    const state: Record<PropertyKey, unknown> = { canvas: this };
    return new Proxy(state, {
      get: (target, key) => {
        if (key in target) return target[key];
        if (key === "getTransform") return () => new DOMMatrix();
        if (key === "measureText") return () => ({ width: 10 });
        if (key === "getImageData" || key === "createImageData") {
          return (width: number, height: number) => ({
            width,
            height,
            data: new Uint8ClampedArray(width * height * 4),
          });
        }
        return () => {};
      },
      set: (target, key, value) => {
        target[key] = value;
        return true;
      },
    });
  } as unknown as typeof getContext;
});
afterAll(() => {
  HTMLCanvasElement.prototype.getContext = getContext;
});

// pdf.js is an optional peer the app registers, so the SDK bundles without it. This runs before
// any test registers it.
describe("document viewer without pdf.js registered", () => {
  it("links to the PDF and tells the developer to register pdf.js", async () => {
    resetMissingLibraryWarnings();
    const warn = mock(() => {});
    const consoleWarn = console.warn;
    console.warn = warn;
    try {
      for (const binding of VIEWER_BINDINGS) {
        const fetched = serve(() => new Response("unused"));
        mounted = binding.mount("document", {
          asset: asset({
            type: "multimedia-document",
            content: { rendered: { kind: "pdf", width: null, height: null }, preview: null },
          }),
          label: "Report",
          messages,
        });
        const view = within(mounted.container);
        await waitFor(() =>
          expect(view.getByRole("alert").textContent).toContain(messages.documentFailed),
        );
        expect(view.getByRole("link", { name: messages.openDocument }).getAttribute("href")).toBe(
          publicUrl("rendered"),
        );
        // The document itself is never downloaded without pdf.js to read it.
        expect(fetched).toEqual([]);
        mounted.unmount();
        mounted = undefined;
      }
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      console.warn = consoleWarn;
    }
  });
});

describe.each(VIEWER_BINDINGS)("$name asset viewers", (binding) => {
  describe("text", () => {
    const hostile = `Line one\n<img src=x onerror="window.__viewerInjected = true"><script>window.__viewerInjected = true</script>\n<b>not bold</b>`;

    it("shows text as text, never as markup", async () => {
      mounted = binding.mount("text", {
        asset: asset({
          type: "plaintext-document",
          content: {
            rendered: null,
            preview: null,
            extractedText: { type: "string", content: hostile },
          },
        }),
        label: "Notes",
      });
      const region = await waitFor(() =>
        within(mounted!.container).getByRole("region", { name: "Notes" }),
      );
      expect(region.textContent).toBe(hostile);
      expect(region.querySelector("img, script, b")).toBeNull();
      expect((window as { __viewerInjected?: boolean }).__viewerInjected).toBeUndefined();
      expect(region.tabIndex).toBe(0);
    });

    it("reads a text asset's rendered file, refreshing an expired signed URL", async () => {
      const onExpired = refresher();
      const fetched = serve((url) =>
        url.includes("/sig_0/")
          ? new Response("expired", { status: 403 })
          : new Response("Hello <i>there</i>"),
      );
      mounted = binding.mount("text", {
        asset: asset({
          type: "plaintext-document",
          content: {
            rendered: null,
            preview: null,
            extractedText: { type: "document", id: "doc_1" },
          },
        }),
        src: SIGNED,
        onExpired,
        label: "Notes",
      });
      const region = await waitFor(() =>
        within(mounted!.container).getByRole("region", { name: "Notes" }),
      );
      expect(region.textContent).toBe("Hello <i>there</i>");
      expect(region.querySelector("i")).toBeNull();
      expect(onExpired).toHaveBeenCalledTimes(1);
      expect(fetched).toEqual([
        "https://signed.example/sig_0/rendered",
        "https://signed.example/sig_1/rendered",
      ]);
    });

    it("falls back to original when rendered is not granted (403) or missing (404)", async () => {
      for (const failure of [
        () => Response.json({ code: "signed-url/not-granted" }, { status: 403 }),
        () => new Response("not found", { status: 404 }),
      ]) {
        const onExpired = refresher();
        const fetched = serve((url) =>
          url.endsWith("/rendered") ? failure() : new Response("Original text"),
        );
        mounted = binding.mount("text", {
          asset: asset({
            type: "plaintext-document",
            content: {
              rendered: null,
              preview: null,
              extractedText: { type: "document", id: "doc_1" },
            },
          }),
          src: SIGNED,
          onExpired,
          label: "Notes",
        });
        const region = await waitFor(() =>
          within(mounted!.container).getByRole("region", { name: "Notes" }),
        );
        expect(region.textContent).toBe("Original text");
        expect(onExpired).not.toHaveBeenCalled();
        expect(fetched).toEqual([
          "https://signed.example/sig_0/rendered",
          "https://signed.example/sig_0/original",
        ]);
        mounted.unmount();
        mounted = undefined;
      }
    });

    it("reads rendered beneath the asset URL of a resource URL", async () => {
      const fetched = serve(() => new Response("Hello"));
      mounted = binding.mount("text", {
        asset: asset({
          type: "plaintext-document",
          content: {
            rendered: null,
            preview: null,
            extractedText: { type: "document", id: "doc_1" },
          },
        }),
        src: publicUrl("original"),
        label: "Notes",
      });
      await waitFor(() =>
        expect(within(mounted!.container).getByRole("region", { name: "Notes" }).textContent).toBe(
          "Hello",
        ),
      );
      expect(fetched).toEqual([publicUrl("rendered")]);
    });

    it("shows the failure notice when no text can be read", async () => {
      const onExpired = refresher();
      serve(() => new Response("gone", { status: 404 }));
      mounted = binding.mount("text", {
        asset: asset({
          type: "plaintext-document",
          content: { rendered: null, preview: null },
        }),
        src: SIGNED,
        onExpired,
        messages,
      });
      await waitFor(() =>
        expect(within(mounted!.container).getByRole("alert").textContent).toContain(
          messages.textFailed,
        ),
      );
      expect(onExpired).toHaveBeenCalledTimes(1);
    });

    it("reads the text again from the failure notice's button", async () => {
      let online = false;
      const getText = mock(async () => {
        if (!online) throw new Error("offline");
        return "Hello again";
      });
      mounted = binding.mount("text", {
        asset: asset({}),
        src: publicUrl("original"),
        label: "Notes",
        getText,
        messages,
      });
      const view = within(mounted.container);
      const retry = await view.findByRole("button", { name: messages.retry });
      online = true;
      retry.click();
      expect((await view.findByRole("region", { name: "Notes" })).textContent).toBe("Hello again");
      expect(view.queryByRole("alert")).toBeNull();
    });
  });

  describe("document", () => {
    beforeAll(() => {
      enablePdf({
        pdfjs: () => import("pdfjs-dist"),
        worker: () => import("pdfjs-dist/build/pdf.worker.min.mjs"),
      });
    });
    const bytes = makePdf(["Hello one", "Hello two", "Hello three"]);
    // pdf.js takes over the buffers it reads, so each response gets its own copy.
    const pdf = () => new Response(bytes.slice());
    const pdfAsset = asset({
      type: "multimedia-document",
      content: {
        rendered: { kind: "pdf", width: null, height: null },
        preview: null,
      },
    });
    const page = (container: HTMLElement, number: number) =>
      within(container).getByRole("group", { name: `msg:page ${number}/3` });

    it("renders the PDF's pages and moves between them", async () => {
      const fetched = serve(pdf);
      mounted = binding.mount("document", { asset: pdfAsset, label: "Report", messages });
      const view = within(mounted.container);
      await waitFor(() => expect(view.getByRole("status").textContent).toBe("msg:page 1/3"), {
        timeout: 15000,
      });
      expect(page(mounted.container, 1).textContent).toContain("Hello one");
      expect(fetched).toEqual([publicUrl("rendered")]);
      const previous = view.getByRole("button", {
        name: messages.previousPage,
      }) as HTMLButtonElement;
      const next = view.getByRole("button", { name: messages.nextPage }) as HTMLButtonElement;
      const field = view.getByRole("spinbutton", { name: messages.pageNumber }) as HTMLInputElement;
      expect(previous.disabled).toBe(true);
      expect(field.value).toBe("1");

      next.click();
      await waitFor(() => expect(page(mounted!.container, 2).textContent).toContain("Hello two"));
      expect(field.value).toBe("2");
      expect(previous.disabled).toBe(false);

      field.value = "3";
      fireEvent.keyDown(field, { key: "Enter", isComposing: true });
      expect(next.disabled).toBe(false);
      fireEvent.keyDown(field, { key: "Enter", keyCode: 229 });
      expect(next.disabled).toBe(false);
      fireEvent.keyDown(field, { key: "Enter" });
      await waitFor(() => expect(page(mounted!.container, 3).textContent).toContain("Hello three"));
      previous.click();
      await waitFor(() => expect(page(mounted!.container, 2).textContent).toContain("Hello two"));

      fireEvent.change(field, { target: { value: "3" } });
      await waitFor(() => expect(page(mounted!.container, 3).textContent).toContain("Hello three"));
      expect(next.disabled).toBe(true);

      // Keys move through the document from its pages region.
      const pages = view.getByRole("region", { name: "Report" });
      expect(pages.tabIndex).toBe(0);
      fireEvent.keyDown(pages, { key: "Home" });
      await waitFor(() => expect(page(mounted!.container, 1).textContent).toContain("Hello one"));
      fireEvent.keyDown(pages, { key: "PageDown" });
      await waitFor(() => expect(page(mounted!.container, 2).textContent).toContain("Hello two"));

      // Zoom leaves fit-to-width, and fitting again turns it back on without re-extracting page text.
      const textLayer = page(mounted.container, 2).querySelector('[data-cl-part="sr"]')!;
      let textMutations = 0;
      const textObserver = new MutationObserver(() => {
        textMutations++;
      });
      textObserver.observe(textLayer, { childList: true, characterData: true, subtree: true });
      const fit = view.getByRole("button", { name: messages.fitWidth });
      expect(fit.getAttribute("aria-pressed")).toBe("true");
      view.getByRole("button", { name: messages.zoomIn }).click();
      await waitFor(() => expect(fit.getAttribute("aria-pressed")).toBe("false"));
      await waitFor(() => expect(view.getByRole("status").textContent).toBe("msg:page 2/3"));
      fit.click();
      await waitFor(() => expect(fit.getAttribute("aria-pressed")).toBe("true"));
      expect(textMutations).toBe(0);
      textObserver.disconnect();

      expect(view.getByRole("link", { name: messages.openDocument }).getAttribute("href")).toBe(
        publicUrl("rendered"),
      );
    }, 30000);

    it("refreshes an expired signed URL before showing the document", async () => {
      const onExpired = refresher();
      serve((url) => (url.includes("/sig_0/") ? new Response("expired", { status: 403 }) : pdf()));
      mounted = binding.mount("document", {
        asset: pdfAsset,
        src: SIGNED,
        onExpired,
        label: "Report",
        messages,
      });
      await waitFor(() => expect(page(mounted!.container, 1).textContent).toContain("Hello one"), {
        timeout: 15000,
      });
      expect(onExpired).toHaveBeenCalledTimes(1);
      expect(
        within(mounted.container)
          .getByRole("link", { name: messages.openDocument })
          .getAttribute("href"),
      ).toBe("https://signed.example/sig_1/rendered");
    }, 30000);

    it("falls back to a link to the PDF when it can't be rendered", async () => {
      const onExpired = refresher();
      serve(() => new Response("not a pdf"));
      mounted = binding.mount("document", {
        asset: pdfAsset,
        src: SIGNED,
        onExpired,
        label: "Report",
        messages,
      });
      const view = within(mounted.container);
      await waitFor(
        () => expect(view.getByRole("alert").textContent).toContain(messages.documentFailed),
        {
          timeout: 15000,
        },
      );
      expect(view.getByRole("link", { name: messages.openDocument }).getAttribute("href")).toBe(
        "https://signed.example/sig_1/rendered",
      );
      expect(view.queryByRole("button", { name: messages.nextPage })).toBeNull();
      expect(onExpired).toHaveBeenCalledTimes(1);
    }, 30000);
  });

  describe("spreadsheet", () => {
    const rows = Array.from(
      { length: 250 },
      (_, index) => `Row ${index + 1}: A=r${index + 1} | C=${index * 2}`,
    );
    const text = [
      '# Sheet "Orders"',
      ...rows,
      "",
      '# Sheet "Secret \\"x\\"" (hidden)',
      "Row 4 (hidden): B=<b>bold</b><script>window.__sheetInjected = true</script> | D (hidden)=y",
      "Comment B4 (Ann): Check this",
      "",
    ].join("\n");
    const spreadsheet = asset({
      type: "multimedia-document",
      content: {
        format: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        rendered: null,
        preview: null,
      },
    });

    it("shows a tab per sheet and pages through a sheet's rows", async () => {
      const getText = mock(async () => text);
      mounted = binding.mount("spreadsheet", {
        asset: spreadsheet,
        getText,
        pageSize: 100,
        messages,
      });
      const view = within(mounted.container);
      const tabs = await waitFor(() => view.getAllByRole("tab"));
      view.getByRole("tablist", { name: messages.sheets });
      expect(tabs.map((tab) => tab.textContent)).toEqual(["Orders", 'msg:hidden Secret "x"']);
      expect(tabs.map((tab) => tab.getAttribute("aria-selected"))).toEqual(["true", "false"]);
      const panel = view.getByRole("tabpanel");
      expect(panel.getAttribute("aria-labelledby")).toBe(tabs[0]!.id);
      expect(tabs[0]!.getAttribute("aria-controls")).toBe(panel.id);

      const bodyRows = () => within(panel).getAllByRole("row").slice(1);
      const rowHeader = (row: HTMLElement) => within(row).getByRole("rowheader").textContent;
      expect(bodyRows()).toHaveLength(100);
      expect(rowHeader(bodyRows()[0]!)).toBe("1");
      expect(
        within(panel)
          .getAllByRole("columnheader")
          .map((header) => header.textContent),
      ).toEqual(["A", "C"]);
      expect(within(panel).getByRole("status").textContent).toBe("1-100/250");
      const previous = within(panel).getByRole("button", {
        name: messages.previousRows,
      }) as HTMLButtonElement;
      expect(previous.disabled).toBe(true);

      within(panel).getByRole("button", { name: messages.nextRows }).click();
      expect(rowHeader(bodyRows()[0]!)).toBe("101");
      within(panel).getByRole("button", { name: messages.nextRows }).click();
      expect(bodyRows()).toHaveLength(50);
      expect(within(panel).getByRole("status").textContent).toBe("201-250/250");
      expect(
        (within(panel).getByRole("button", { name: messages.nextRows }) as HTMLButtonElement)
          .disabled,
      ).toBe(true);
      expect(getText).toHaveBeenCalledTimes(1);

      // Arrow keys move between sheets; each keeps its own page.
      fireEvent.keyDown(tabs[0]!, { key: "ArrowRight" });
      expect(tabs.map((tab) => tab.getAttribute("aria-selected"))).toEqual(["false", "true"]);
      expect(document.activeElement).toBe(tabs[1]!);
      fireEvent.keyDown(tabs[1]!, { key: "ArrowRight" });
      expect(tabs[0]!.getAttribute("aria-selected")).toBe("true");
      expect(within(panel).getByRole("status").textContent).toBe("201-250/250");
    });

    it("shows cell text as text, never as markup", async () => {
      mounted = binding.mount("spreadsheet", { asset: spreadsheet, text, messages });
      const view = within(mounted.container);
      const tabs = await waitFor(() => view.getAllByRole("tab"));
      tabs[1]!.click();
      const panel = view.getByRole("tabpanel");
      const [, row] = within(panel).getAllByRole("row");
      const cells = within(row!).getAllByRole("cell");
      expect(cells.map((cell) => cell.textContent)).toEqual([
        "<b>bold</b><script>window.__sheetInjected = true</script>",
        "y",
      ]);
      expect(panel.querySelector("table b, table script")).toBeNull();
      expect((window as { __sheetInjected?: boolean }).__sheetInjected).toBeUndefined();
      expect(within(panel).getByRole("listitem").textContent).toBe("Comment B4 (Ann): Check this");
    });

    it("reads the sheets from a text asset's inline text", async () => {
      mounted = binding.mount("spreadsheet", {
        asset: asset({
          type: "plaintext-document",
          content: {
            rendered: null,
            preview: null,
            extractedText: { type: "string", content: '# Sheet "Only"\nRow 2: B=two\n' },
          },
        }),
        messages,
      });
      const view = within(mounted.container);
      const cell = await waitFor(() => view.getByRole("cell", { name: "two" }));
      // One sheet needs no tabs.
      expect(view.queryByRole("tablist")).toBeNull();
      expect(within(cell.closest("tr")!).getByRole("rowheader").textContent).toBe("2");
    });
  });
});

describe("React CalmLensSpreadsheet StrictMode", () => {
  const spreadsheet = asset({
    type: "multimedia-document",
    content: {
      format: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      rendered: null,
      preview: null,
    },
  });

  it("issues at most one getText fetch in React StrictMode and aborts on real unmount", async () => {
    const signals: AbortSignal[] = [];
    let resolveText!: (value: string) => void;
    const getText = mock(
      (signal?: AbortSignal) =>
        new Promise<string>((resolve) => {
          if (signal) signals.push(signal);
          resolveText = resolve;
        }),
    );

    const container = document.body.appendChild(document.createElement("div"));
    const root = createRoot(container);
    onTestFinished(() => {
      root.unmount();
      container.remove();
    });

    flushSync(() =>
      root.render(
        createElement(
          StrictMode,
          null,
          createElement(CalmLensSpreadsheet, {
            src: publicUrl("original"),
            asset: spreadsheet,
            getText,
            messages,
          }),
        ),
      ),
    );

    expect(getText).toHaveBeenCalledTimes(1);
    expect(signals).toHaveLength(1);
    expect(signals[0]!.aborted).toBe(false);

    resolveText('# Sheet "Only"\nRow 1: A=one\n');
    const cell = await waitFor(() => within(container).getByRole("cell", { name: "one" }));
    expect(cell.textContent).toBe("one");
    expect(getText).toHaveBeenCalledTimes(1);

    // A real unmount before a separate pending getText resolves aborts its signal.
    let resolvePending!: (value: string) => void;
    const abortSignals: AbortSignal[] = [];
    const pendingGetText = mock(
      (signal?: AbortSignal) =>
        new Promise<string>((resolve) => {
          if (signal) abortSignals.push(signal);
          resolvePending = resolve;
        }),
    );
    const container2 = document.body.appendChild(document.createElement("div"));
    const root2 = createRoot(container2);
    flushSync(() =>
      root2.render(
        createElement(CalmLensSpreadsheet, {
          src: publicUrl("original"),
          asset: spreadsheet,
          getText: pendingGetText,
          messages,
        }),
      ),
    );
    expect(abortSignals[0]?.aborted).toBe(false);
    root2.unmount();
    container2.remove();
    await Promise.resolve();
    expect(abortSignals[0]?.aborted).toBe(true);
    resolvePending("");
  });
});
