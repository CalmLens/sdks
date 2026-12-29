import { describe, expect, it, mock } from "bun:test";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { act, StrictMode, useState } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { signClientTokenWithApiKey } from "../src/client/CalmLensClientTokens";
import { CalmLensMediaPicker, type PickedAsset, useCalmLensMediaPicker } from "../src/react";
import { reactMount } from "./react-mount";

const mount = reactMount();
const PROJECT = "proj_7Hq2Lm4Np8Rs";

const asset = (id: string, extra: Partial<PickedAsset> = {}): PickedAsset => ({
  id,
  name: `${id}.jpg`,
  mimeType: "image/jpeg",
  kind: "image",
  size: 1000,
  width: 400,
  height: 300,
  folderId: null,
  createdAt: 1_764_547_200_000,
  visibility: "public",
  url: `https://cdn.calmlens.com/v1/assets/proj_1/${id}/rendered`,
  previewUrl: `https://cdn.calmlens.com/v1/assets/proj_1/${id}/preview`,
  altText: "",
  ...extra,
});

/** Files by the token that lists them. */
const api = (byToken: Record<string, PickedAsset[]>) =>
  mock(async (address: string, init: RequestInit = {}) => {
    const url = new URL(address);
    const token = new Headers(init.headers).get("authorization")!.replace("Bearer ", "");
    const files = byToken[token] ?? [];
    if (init.method === "DELETE") {
      const id = url.pathname.split("/").at(-1);
      byToken[token] = files.filter((file) => file.id !== id);
      return Response.json({ id, trashed: true });
    }
    if (url.pathname.endsWith("/folders")) return Response.json({ items: [] });
    if (url.pathname.endsWith("/search")) {
      const query = url.searchParams.get("query")!;
      return Response.json({
        items: files.filter(({ name }) => name.includes(query)).map((file) => ({ asset: file })),
      });
    }
    const filter = url.searchParams.get("filter");
    return Response.json({
      items: files.filter(({ id }) => !filter || filter.includes(`"${id}"`)),
      nextCursor: null,
    });
  });

const tokenFor = async (more: object) =>
  (
    await signClientTokenWithApiKey("ck_live_picker_tests_0123456789abcdef", {
      projectId: PROJECT,
      read: true,
      ...more,
    })
  ).token;

const show = async (node: React.ReactNode) => (await mount(node)).host;

describe("CalmLensMediaPicker's pieces", () => {
  it("lists several sources in the app's own layout, each with what its token allows", async () => {
    const own = await tokenFor({ delete: true, upload: { uploaderId: "upl_1", singleUse: false } });
    const shared = await tokenFor({});
    const fetch = api({ [own]: [asset("mine")], [shared]: [asset("stock")] });
    const onSelect = mock();
    const host = await show(
      <StrictMode>
        <CalmLensMediaPicker.Root
          projectId={PROJECT}
          fetch={fetch as never}
          onSelect={onSelect}
          sources={[
            { id: "page", label: "On your page", items: [asset("hero")] },
            { id: "yours", label: "Yours", token: own },
            { id: "stock", label: "Stock", token: shared },
          ]}
        >
          <CalmLensMediaPicker.Upload source="yours" asChild>
            <button type="button" className="mine">
              Add a photo
            </button>
          </CalmLensMediaPicker.Upload>
          <CalmLensMediaPicker.Upload source="stock" data-testid="stock-upload" />
          <CalmLensMediaPicker.Grid source="page" className="grid" />
          <CalmLensMediaPicker.Grid source="yours" />
          <CalmLensMediaPicker.Grid source="stock">
            {(file) => (
              <CalmLensMediaPicker.Item asset={file} className="photo">
                <CalmLensMediaPicker.ItemImage asset={file} />
                <em>Free: {file.name}</em>
              </CalmLensMediaPicker.Item>
            )}
          </CalmLensMediaPicker.Grid>
          <CalmLensMediaPicker.Delete />
          <CalmLensMediaPicker.Select>Use it</CalmLensMediaPicker.Select>
          <CalmLensMediaPicker.Panel />
        </CalmLensMediaPicker.Root>
      </StrictMode>,
    );
    const ui = within(host);
    const stock = await ui.findByRole("option", { name: /stock\.jpg/ });
    expect(stock.className).toBe("photo");
    expect(within(stock).getByText("Free: stock.jpg")).toBeTruthy();
    expect(
      within(ui.getByRole("listbox", { name: "On your page" })).getAllByRole("option"),
    ).toHaveLength(1);
    expect(ui.getByRole("listbox", { name: "On your page" }).className).toBe("grid");
    expect(ui.getByRole("button", { name: "Add a photo" }).className).toBe("mine");
    expect(ui.getByTestId("stock-upload").hidden).toBe(true);

    await act(async () => stock.click());
    expect(stock.getAttribute("aria-selected")).toBe("true");
    expect(ui.queryByRole("button", { name: "Delete" })).toBeNull();
    await act(async () => ui.getByRole("button", { name: "Use it" }).click());
    expect(onSelect.mock.calls.at(-1)![0].map(({ id }: PickedAsset) => id)).toEqual(["stock"]);

    // One choice across every source.
    const mine = ui.getByRole("option", { name: /mine\.jpg/ });
    await act(async () => mine.click());
    expect(stock.getAttribute("aria-selected")).toBe("false");
    await act(async () => ui.getByRole("button", { name: "Delete" }).click());
    const dialog = ui.getByRole("alertdialog");
    await act(async () => within(dialog).getByRole("button", { name: "Delete" }).click());
    await waitFor(() => expect(ui.queryByRole("option", { name: /mine\.jpg/ })).toBeNull());
    expect(ui.queryByRole("alertdialog")).toBeNull();
  });

  it("searches every source at once, the app's own files too", async () => {
    const token = await tokenFor({});
    const fetch = api({ [token]: [asset("red-cat"), asset("dog")] });
    const host = await show(
      <CalmLensMediaPicker.Root
        projectId={PROJECT}
        token={token}
        fetch={fetch as never}
        sources={[{ id: "page", items: [asset("cat"), asset("boat")] }, { id: "all" }]}
      >
        <CalmLensMediaPicker.Search placeholder="Find a photo" />
        <CalmLensMediaPicker.Grid source="page" />
        <CalmLensMediaPicker.Grid source="all" />
      </CalmLensMediaPicker.Root>,
    );
    const ui = within(host);
    await ui.findByRole("option", { name: /dog/ });
    const search = ui.getByPlaceholderText("Find a photo");
    await act(async () => fireEvent.input(search, { target: { value: "cat" } }));
    await waitFor(() =>
      expect(ui.getAllByRole("option").map(({ dataset }) => dataset.clAssetId)).toEqual([
        "cat",
        "red-cat",
      ]),
    );
  });

  it("lets the app upload, edit and delete the files it lists itself", async () => {
    const removed = mock();
    const renamed = mock();
    const App = () => {
      const [files, setFiles] = useState([{ id: "a", name: "a.jpg", mimeType: "image/jpeg" }]);
      return (
        <CalmLensMediaPicker.Root
          onSelect={() => {}}
          sources={[
            {
              id: "yours",
              label: "Yours",
              items: files,
              upload: async (file) => {
                setFiles((all) => [{ id: "new", name: file.name, mimeType: file.type }, ...all]);
                return { assetId: "new" };
              },
              onEdit: ({ id }, changes) => renamed(id, changes),
              onDelete: ({ id }) => {
                removed(id);
                setFiles((all) => all.filter((file) => file.id !== id));
              },
            },
          ]}
        >
          <Add />
          <CalmLensMediaPicker.Uploads />
          <CalmLensMediaPicker.Grid />
          <CalmLensMediaPicker.Edit />
          <CalmLensMediaPicker.Delete />
          <CalmLensMediaPicker.Panel />
        </CalmLensMediaPicker.Root>
      );
    };
    const Add = () => {
      const { addFiles } = useCalmLensMediaPicker();
      const file = new File(["x"], "fresh.jpg", { type: "image/jpeg" });
      return (
        <button type="button" onClick={() => addFiles([file])}>
          add
        </button>
      );
    };
    const ui = within(await show(<App />));
    await act(async () => ui.getByRole("button", { name: "add" }).click());
    const added = await ui.findByRole("option", { name: /fresh/ });
    await waitFor(() => expect(added.getAttribute("aria-selected")).toBe("true"));

    await act(async () => ui.getByRole("button", { name: "Edit details" }).click());
    await act(async () =>
      fireEvent.input(ui.getByLabelText("Name"), { target: { value: "Shop.jpg" } }),
    );
    await act(async () => ui.getByRole("button", { name: "Save" }).click());
    expect(renamed.mock.calls).toEqual([["new", { name: "Shop.jpg" }]]);

    await act(async () => ui.getByRole("button", { name: "Delete" }).click());
    const dialog = ui.getByRole("alertdialog");
    await act(async () => within(dialog).getByRole("button", { name: "Delete" }).click());
    expect(removed.mock.calls).toEqual([["new"]]);
    expect(ui.getAllByRole("option")).toHaveLength(1);
  });

  it("gives the hook its state and actions, and stays put when the app renders again", async () => {
    const token = await tokenFor({});
    const fetch = api({ [token]: [asset("a"), asset("b")] });
    const Mine = () => {
      const { sources, selected, toggle, clearSelection } = useCalmLensMediaPicker();
      return (
        <>
          <p data-testid="chosen">{selected.map(({ id }) => id).join()}</p>
          {sources[0]!.assets.map((file) => (
            <button key={file.id} type="button" onClick={() => toggle(file)}>
              {file.id}
            </button>
          ))}
          <button type="button" onClick={clearSelection}>
            none
          </button>
        </>
      );
    };
    const App = () => {
      const [count, setCount] = useState(0);
      return (
        <CalmLensMediaPicker.Root
          projectId={PROJECT}
          token={token}
          fetch={fetch as never}
          multiple
          onSelectionChange={(assets) => setCount(assets.length)}
        >
          <Mine />
          <output>{count}</output>
        </CalmLensMediaPicker.Root>
      );
    };
    const ui = within(await show(<App />));
    const listed = fetch.mock.calls.length;
    for (const name of ["a", "b"]) {
      const button = await ui.findByRole("button", { name });
      await act(async () => button.click());
    }
    expect(ui.getByTestId("chosen").textContent).toBe("a,b");
    expect(ui.getByRole("status").textContent).toBe("2");
    await act(async () => ui.getByRole("button", { name: "none" }).click());
    expect(ui.getByTestId("chosen").textContent).toBe("");
    expect(fetch.mock.calls.length).toBeLessThanOrEqual(listed + 2);
  });

  it("sends its first page from the server and takes it over without a mismatch", async () => {
    const token = await tokenFor({});
    const App = () => (
      <CalmLensMediaPicker.Root
        projectId={PROJECT}
        token={token}
        fetch={api({ [token]: [] }) as never}
        initialPage={{ items: [asset("first")], folders: [], nextCursor: null }}
        onSelect={() => {}}
      >
        <CalmLensMediaPicker.Search />
        <CalmLensMediaPicker.Grid />
        <CalmLensMediaPicker.Select />
        <CalmLensMediaPicker.Panel />
      </CalmLensMediaPicker.Root>
    );
    const host = document.body.appendChild(document.createElement("div"));
    host.innerHTML = renderToString(<App />);
    const sent = within(host).getByRole("option", { name: /first/ });
    expect(sent.closest('[role="listbox"]')).toBeTruthy();
    const problems = mock();
    const error = console.error;
    console.error = problems;
    try {
      await act(async () => {
        hydrateRoot(host, <App />, { onRecoverableError: problems });
      });
    } finally {
      console.error = error;
    }
    expect(problems.mock.calls).toEqual([]);
    const option = within(host).getByRole("option", { name: /first/ });
    await act(async () => option.click());
    expect(within(host).getByRole<HTMLButtonElement>("button", { name: "Select" }).disabled).toBe(
      false,
    );
  });

  it("says where a piece belongs when it's outside Root", () => {
    const error = console.error;
    console.error = () => {};
    try {
      expect(() => renderToString(<CalmLensMediaPicker.Search />)).toThrow(
        "CalmLensMediaPicker.Search must be inside CalmLensMediaPicker.Root",
      );
    } finally {
      console.error = error;
    }
  });
});
