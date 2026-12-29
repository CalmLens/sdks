import { expect, it, mock } from "bun:test";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { act, StrictMode, useState } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { CalmLensPageStrip, type PageStripDocument, useCalmLensPageStrip } from "../src/react";
import { reactMount } from "./react-mount";

const mount = reactMount();
const pdf = (numPages: number): PageStripDocument => ({
  numPages,
  getPage: async () => ({
    rotate: 0,
    getViewport: ({ scale }) => ({ width: 100 * scale, height: 140 * scale }),
    render: () => ({ promise: Promise.resolve(), cancel: () => {} }),
  }),
});

const Summary = () => {
  const { pages, leftOut, selected, move } = useCalmLensPageStrip();
  return (
    <>
      <output>
        {`${pages.map(({ page }) => page)} | ${leftOut.map(({ page }) => page)} | ${selected}`}
      </output>
      <button type="button" onClick={() => move(pages.at(-1)!, 0)}>
        Last to first
      </button>
    </>
  );
};
const Layout = (props: React.ComponentProps<typeof CalmLensPageStrip.Root>) => (
  <CalmLensPageStrip.Root {...props}>
    <Summary />
    <CalmLensPageStrip.List className="pages">
      {({ page }) => (
        <CalmLensPageStrip.Item>
          <CalmLensPageStrip.Page />
          <CalmLensPageStrip.Handle asChild>
            <i>Drag {page}</i>
          </CalmLensPageStrip.Handle>
          <CalmLensPageStrip.Later>{page} later</CalmLensPageStrip.Later>
          <CalmLensPageStrip.Remove>Leave out {page}</CalmLensPageStrip.Remove>
        </CalmLensPageStrip.Item>
      )}
    </CalmLensPageStrip.List>
    <CalmLensPageStrip.LeftOut>
      {({ page }) => (
        <CalmLensPageStrip.Item>
          <CalmLensPageStrip.Add>Put back {page}</CalmLensPageStrip.Add>
        </CalmLensPageStrip.Item>
      )}
    </CalmLensPageStrip.LeftOut>
    <CalmLensPageStrip.Status />
  </CalmLensPageStrip.Root>
);

it("orders pages in a layout of the app's own", async () => {
  const onSelect = mock();
  const document_ = pdf(3);
  const App = () => {
    const [pages, setPages] = useState<number[]>();
    return (
      <StrictMode>
        <Layout document={document_} pages={pages} onPagesChange={setPages} onSelect={onSelect} />
      </StrictMode>
    );
  };
  const { host } = await mount(<App />);
  const ui = within(host);
  const press = (name: string) =>
    act(async () => {
      const button = ui.getByRole("button", { name });
      button.focus();
      button.click();
    });
  const shown = () => host.querySelector("output")!.textContent;
  expect(shown()).toBe("1,2,3 |  | undefined");

  await press("1 later");
  expect(shown()).toBe("2,1,3 |  | undefined");
  await waitFor(() =>
    expect(document.activeElement).toBe(ui.getByRole("button", { name: "1 later" })),
  );
  await press("Leave out 3");
  expect(shown()).toBe("2,1 | 3 | undefined");
  await press("Put back 3");
  await press("Last to first");
  expect(shown()).toBe("3,2,1 |  | undefined");
  await press("Show page 2");
  expect(onSelect).toHaveBeenCalledWith(2);
  expect(ui.getByRole("button", { name: "Show page 2" }).getAttribute("aria-current")).toBe("true");
});

it("drags a page by its handle, with no row or marker in the layout", async () => {
  const onPagesChange = mock();
  const { host } = await mount(<Layout document={pdf(3)} onPagesChange={onPagesChange} />);
  const ui = within(host);
  const items = within(ui.getByRole("list")).getAllByRole("listitem");
  items.forEach((item, index) => {
    item.getBoundingClientRect = () => new DOMRect(index * 100, 0, 100, 100);
  });
  items[0]!.parentElement!.getBoundingClientRect = () => new DOMRect(0, 0, 300, 100);
  const pointer = { pointerId: 1, button: 0 };
  await act(async () => {
    fireEvent.pointerDown(ui.getByText("Drag 1"), { ...pointer, clientX: 50 });
    fireEvent.pointerMove(window, { ...pointer, clientX: 280 });
    fireEvent.pointerUp(window, { ...pointer, clientX: 280 });
  });
  expect(onPagesChange).toHaveBeenLastCalledWith([2, 3, 1]);
});

it("says that the PDF is loading or can't be opened", async () => {
  const { host } = await mount(<Layout src="javascript:alert(1)" />);
  const ui = within(host);
  await ui.findByRole("button", { name: "Try again" });
  expect(ui.queryByRole("list")).toBeNull();
});

it("sends the pages from the server, and takes them over without a mismatch", async () => {
  const strip = pdf(2);
  const App = () => <Layout document={strip} onPagesChange={() => {}} />;
  const host = document.body.appendChild(document.createElement("div"));
  host.innerHTML = renderToString(<App />);
  const pages = () => within(host).getAllByRole("button", { name: /Show page/ });
  expect(pages()).toHaveLength(2);
  const problems = mock();
  const error = console.error;
  console.error = problems;
  try {
    const root = await act(async () =>
      hydrateRoot(host, <App />, { onRecoverableError: problems }),
    );
    expect(pages()).toHaveLength(2);
    await act(async () => root.unmount());
  } finally {
    console.error = error;
  }
  expect(problems.mock.calls).toEqual([]);
});
