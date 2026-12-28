import { afterEach, describe, expect, it, mock, onTestFinished } from "bun:test";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { enablePdf } from "../src/ui";
import { getPdfLoaders, type PdfLoaders } from "../src/ui/MediaLibraries";
import type { PageStripDocument } from "../src/ui/pages";
import { type MountedBinding, WIDGET_BINDINGS } from "./widget-mount";

const messages = {
  label: "msg:pages",
  leftOut: "msg:left",
  show: "msg:show {page}",
  earlier: "msg:earlier {page}",
  later: "msg:later {page}",
  remove: "msg:remove {page}",
  add: "msg:add {page}",
  moved: "msg:moved {page} {number}/{total}",
  failed: "msg:failed",
  retry: "msg:retry",
};

const pdf = (numPages: number): PageStripDocument => ({
  numPages,
  getPage: async () => ({
    rotate: 0,
    getViewport: ({ scale }) => ({ width: 100 * scale, height: 140 * scale }),
    render: () => ({ promise: Promise.resolve(), cancel: () => {} }),
  }),
});

let mounted: MountedBinding | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  document.body.replaceChildren();
});

describe.each(WIDGET_BINDINGS)("CalmLensPageStrip ($name)", ({ mount }) => {
  const view = () => within(mounted!.container);
  const press = async (name: string) => {
    const button = await view().findByRole("button", { name });
    button.focus();
    fireEvent.click(button);
  };

  it("picks a page", async () => {
    const onSelect = mock();
    mounted = await mount("CalmLensPageStrip", {
      document: pdf(3),
      selected: 1,
      messages,
      onSelect,
    });
    await press("msg:show 2");
    expect(onSelect).toHaveBeenCalledWith(2);
    await waitFor(() =>
      expect(view().getByRole("button", { name: "msg:show 2" }).getAttribute("aria-current")).toBe(
        "true",
      ),
    );
    expect(view().queryByRole("button", { name: "msg:remove 2" })).toBeNull();
  });

  it("moves pages, leaves them out and puts them back where they were", async () => {
    const onPagesChange = mock();
    mounted = await mount("CalmLensPageStrip", { document: pdf(4), messages, onPagesChange });
    await press("msg:later 1");
    expect(onPagesChange).toHaveBeenLastCalledWith([2, 1, 3, 4]);
    expect(view().getByText("msg:moved 1 2/4")).toBeTruthy();
    expect(document.activeElement?.getAttribute("aria-label")).toBe("msg:later 1");

    await press("msg:remove 3");
    expect(onPagesChange).toHaveBeenLastCalledWith([2, 1, 4]);
    expect(document.activeElement?.getAttribute("aria-label")).toBe("msg:show 4");
    within(view().getByRole("list", { name: messages.leftOut })).getByRole("button", {
      name: "msg:show 3",
    });

    await press("msg:add 3");
    expect(onPagesChange).toHaveBeenLastCalledWith([2, 1, 3, 4]);
    expect(view().queryByRole("list", { name: messages.leftOut })).toBeNull();
  });

  it("keeps at least one page, and takes the pages it's given", async () => {
    const options = { document: pdf(3), messages, onPagesChange: mock() };
    mounted = await mount("CalmLensPageStrip", { ...options, pages: [2] });
    await view().findByRole("button", { name: "msg:show 2" });
    expect(view().queryByRole("button", { name: "msg:remove 2" })).toBeNull();
    await mounted.update({ ...options, pages: [3, 3] });
    await waitFor(() =>
      expect(view().getAllByRole("button", { name: "msg:show 3" })).toHaveLength(2),
    );
  });

  it("does nothing while disabled", async () => {
    const onPagesChange = mock();
    mounted = await mount("CalmLensPageStrip", {
      document: pdf(2),
      disabled: true,
      messages,
      onPagesChange,
    });
    await press("msg:later 1");
    expect(onPagesChange).not.toHaveBeenCalled();
  });

  it("says when the PDF can't be opened", async () => {
    mounted = await mount("CalmLensPageStrip", { src: "javascript:alert(1)", messages });
    await waitFor(() => expect(view().getByText(messages.failed)).toBeTruthy());
  });

  it("opens the PDF again from the failure notice's button", async () => {
    const loaders = getPdfLoaders();
    onTestFinished(() => {
      // Nothing was registered before, which later tests rely on
      enablePdf(loaders as PdfLoaders);
    });
    const pdfjs = mock(async () => {
      throw new Error("offline");
    });
    enablePdf({ pdfjs });
    mounted = await mount("CalmLensPageStrip", {
      src: "https://cdn.example.test/report.pdf",
      messages,
    });
    await press(messages.retry);
    await waitFor(() => expect(pdfjs).toHaveBeenCalledTimes(2));
    await view().findByRole("button", { name: messages.retry });
  });
});
