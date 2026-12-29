import { expect, it, mock } from "bun:test";
import { waitFor, within } from "@testing-library/dom";
import { act, StrictMode, useState } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { CalmLensPhotoEditor, type EditorPhoto, useCalmLensPhotoEditor } from "../src/react";
import { reactMount } from "./react-mount";

const mount = reactMount();
const photo = (id: string): EditorPhoto => ({
  id,
  url: `https://cdn.example.com/${id}.jpg`,
  alt: id,
});
const image = (name: string) => new File([new Uint8Array(16)], name, { type: "image/png" });

const Mine = () => {
  const { items, free, addFiles, move } = useCalmLensPhotoEditor();
  return (
    <>
      <output>{`${items.length} of ${items.length + free}`}</output>
      <button type="button" onClick={() => void move(items.at(-1)!, 0)}>
        Last to first
      </button>
      <button type="button" onClick={() => addFiles([image("dropped.png")])}>
        Add a file
      </button>
    </>
  );
};
const Layout = (props: React.ComponentProps<typeof CalmLensPhotoEditor.Root>) => (
  <CalmLensPhotoEditor.Root {...props}>
    <Mine />
    <CalmLensPhotoEditor.Add asChild>
      <button type="button">Choose photos</button>
    </CalmLensPhotoEditor.Add>
    <CalmLensPhotoEditor.List className="photos">
      {(item) => (
        <CalmLensPhotoEditor.Item>
          <CalmLensPhotoEditor.ItemImage />
          <CalmLensPhotoEditor.ItemStatus />
          <CalmLensPhotoEditor.Remove>Remove {item.id}</CalmLensPhotoEditor.Remove>
          <CalmLensPhotoEditor.Earlier>{item.id} earlier</CalmLensPhotoEditor.Earlier>
        </CalmLensPhotoEditor.Item>
      )}
    </CalmLensPhotoEditor.List>
    <CalmLensPhotoEditor.Error />
  </CalmLensPhotoEditor.Root>
);
const order = (host: HTMLElement) =>
  within(host)
    .getAllByRole("img")
    .map((element) => element.getAttribute("alt"));

it("moves, removes and adds photos in a layout of the app's own", async () => {
  const given = [photo("a"), photo("b"), photo("c")];
  const onRemove = mock();
  const onReorder = mock();
  const upload = mock(async () => ({ assetId: "d", status: "allowed" as const }));
  const App = () => {
    const [photos, setPhotos] = useState(given);
    return (
      <StrictMode>
        <Layout
          photos={photos}
          upload={upload}
          onAdd={({ assetId }) => setPhotos((now) => [...now, photo(assetId!)])}
          onRemove={(removed) => {
            onRemove(removed);
            setPhotos((now) => now.filter(({ id }) => id !== removed.id));
          }}
          onReorder={(ids) => {
            onReorder(ids);
            setPhotos((now) => ids.map((id) => now.find((one) => one.id === id)!));
          }}
        />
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
  expect(ui.getByText("3 of 6")).toBeTruthy();

  await press("c earlier");
  expect(onReorder).toHaveBeenLastCalledWith(["a", "c", "b"]);
  expect(order(host)).toEqual(["a", "c", "b"]);
  await waitFor(() =>
    expect(document.activeElement).toBe(ui.getByRole("button", { name: "c earlier" })),
  );
  await press("Last to first");
  expect(order(host)).toEqual(["b", "a", "c"]);

  await press("Remove a");
  expect(onRemove.mock.calls[0]![0]).toBe(given[0]);
  expect(order(host)).toEqual(["b", "c"]);
  await waitFor(() =>
    expect(document.activeElement).toBe(ui.getByRole("button", { name: "Remove c" })),
  );

  // The page has no file input of the editor's to open.
  const opened: HTMLInputElement[] = [];
  const click = HTMLInputElement.prototype.click;
  HTMLInputElement.prototype.click = function (this: HTMLInputElement) {
    opened.push(this);
  };
  try {
    await press("Choose photos");
  } finally {
    HTMLInputElement.prototype.click = click;
  }
  expect(opened.map(({ type, multiple }) => ({ type, multiple }))).toEqual([
    { type: "file", multiple: true },
  ]);
  Object.defineProperty(opened[0]!, "files", { value: [image("chosen.png")] });
  await act(async () => opened[0]!.dispatchEvent(new Event("change")));
  await waitFor(() => expect(order(host)).toEqual(["b", "c", "d"]));
  expect(upload).toHaveBeenCalledTimes(1);
});

it("shows an upload on its way, and says why a change wasn't saved", async () => {
  const { host } = await mount(
    <Layout
      photos={[photo("a"), photo("b")]}
      upload={() => new Promise(() => {})}
      onReorder={() => Promise.reject(new Error("no"))}
    />,
  );
  const ui = within(host);
  await act(async () => ui.getByRole("button", { name: "Add a file" }).click());
  const items = within(ui.getByRole("list")).getAllByRole("listitem");
  expect(items).toHaveLength(3);
  await act(async () =>
    within(items[2]!)
      .getByRole("button", { name: /Remove upload/ })
      .click(),
  );
  expect(within(ui.getByRole("list")).getAllByRole("listitem")).toHaveLength(2);

  await act(async () => ui.getByRole("button", { name: "b earlier" }).click());
  await ui.findByRole("alert");
  expect(order(host)).toEqual(["a", "b"]);
});

it("sends the photos from the server, and takes them over without a mismatch", async () => {
  const App = () => <Layout photos={[photo("a"), photo("b")]} onRemove={() => {}} />;
  const host = document.body.appendChild(document.createElement("div"));
  host.innerHTML = renderToString(<App />);
  expect(order(host)).toEqual(["a", "b"]);
  const problems = mock();
  const error = console.error;
  console.error = problems;
  try {
    const root = await act(async () =>
      hydrateRoot(host, <App />, { onRecoverableError: problems }),
    );
    expect(order(host)).toEqual(["a", "b"]);
    await act(async () => root.unmount());
  } finally {
    console.error = error;
  }
  expect(problems.mock.calls).toEqual([]);
});
