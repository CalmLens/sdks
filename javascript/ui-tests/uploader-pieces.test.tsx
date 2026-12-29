import { afterEach, expect, it, mock, spyOn } from "bun:test";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { act, type ComponentProps, StrictMode, useState } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { CalmLensUploader, useCalmLensUploader } from "../src/react";
import { reactMount } from "./react-mount";

const mount = reactMount();
const messages = {
  chooseFile: "msg:choose",
  chooseFiles: "msg:choose",
  chooseAnother: "msg:another",
  uploading: "msg:uploading",
  retry: "msg:retry",
  remove: "msg:remove {name}",
  cancel: "msg:cancel {name}",
  maxFileSizeHint: "msg:limit {size}",
  "file/too-many": "msg:too-many {limit}",
};

/** Uploads that end when the test says. */
const makeUploads = () => {
  const waiting: { resolve(value: unknown): void; reject(error: Error): void }[] = [];
  return {
    upload: mock(
      () => new Promise<any>((resolve, reject) => void waiting.push({ resolve, reject })),
    ),
    finish: (index: number, status: string) =>
      act(async () => waiting[index]!.resolve({ assetId: `asset_${index}`, status })),
    fail: (index: number) => act(async () => waiting[index]!.reject(new Error("offline"))),
  };
};
const photo = (name: string) => new File(["photo"], name, { type: "image/png" });
const drop = (zone: Element, ...files: File[]) =>
  act(async () => fireEvent.drop(zone, { dataTransfer: { files } }));

const pickers = spyOn(HTMLInputElement.prototype, "click");
afterEach(() => pickers.mockClear());

const Mine = () => {
  const { items, hasRoom, dragging, openPicker, clear } = useCalmLensUploader();
  return (
    <>
      <output>{`${items.length} ${hasRoom ? "room" : "full"}${dragging ? " over" : ""}`}</output>
      <button type="button" onClick={openPicker}>
        browse
      </button>
      <button type="button" onClick={clear}>
        clear
      </button>
    </>
  );
};
const Layout = (props: Partial<ComponentProps<typeof CalmLensUploader.Root>>) => (
  <CalmLensUploader.Root theme={null} messages={messages} multiple {...props}>
    <CalmLensUploader.Dropzone data-testid="zone">
      <a href="#rules">the rules</a>
      <CalmLensUploader.Hint />
    </CalmLensUploader.Dropzone>
    <CalmLensUploader.Choose asChild>
      <button type="button" className="mine" />
    </CalmLensUploader.Choose>
    <CalmLensUploader.Notice />
    <CalmLensUploader.List>
      {({ file }) => (
        <CalmLensUploader.Item aria-label={file.name}>
          <CalmLensUploader.Thumbnail />
          <CalmLensUploader.Progress />
          <CalmLensUploader.Status data-testid="status" />
          <CalmLensUploader.Retry>Once more</CalmLensUploader.Retry>
          <CalmLensUploader.Remove />
        </CalmLensUploader.Item>
      )}
    </CalmLensUploader.List>
    <Mine />
  </CalmLensUploader.Root>
);

it("uploads in a layout of the app's own as the app renders again", async () => {
  const { upload, finish, fail } = makeUploads();
  const onUploaded = mock();
  const App = () => {
    const [count, setCount] = useState(0);
    return (
      <Layout
        upload={upload}
        checkStatus={false}
        title={`${count} done`}
        onUploaded={(asset) => {
          onUploaded(asset);
          setCount((done) => done + 1);
        }}
      />
    );
  };
  const { host } = await mount(
    <StrictMode>
      <App />
    </StrictMode>,
  );
  const ui = within(host);
  const zone = ui.getByTestId("zone");
  await act(async () => fireEvent.dragOver(zone));
  expect(ui.getByText("0 room over")).toBeTruthy();
  await drop(zone, photo("a.png"), photo("b.png"));
  expect(ui.getByText("2 room")).toBeTruthy();

  const row = (name: string) => within(ui.getByRole("listitem", { name }));
  expect(row("a.png").getByRole("progressbar")).toBeTruthy();
  await waitFor(() => expect(upload).toHaveBeenCalledTimes(2));
  await finish(0, "accepted");
  await waitFor(() => expect(onUploaded).toHaveBeenCalledTimes(1));
  expect(ui.getByTitle("1 done")).toBeTruthy();
  expect(row("a.png").queryByRole("progressbar")).toBeNull();
  expect(row("a.png").queryByRole("button", { name: "Once more" })).toBeNull();

  await fail(1);
  const again = await row("b.png").findByRole("button", { name: "Once more" });
  await act(async () => again.click());
  await waitFor(() => expect(upload).toHaveBeenCalledTimes(3));
  await finish(2, "accepted");
  await waitFor(() => expect(onUploaded).toHaveBeenCalledTimes(2));

  await act(async () => row("a.png").getByRole("button", { name: "msg:remove a.png" }).click());
  expect(ui.queryByRole("listitem", { name: "a.png" })).toBeNull();
  await act(async () => ui.getByRole("button", { name: "clear" }).click());
  expect(ui.queryByRole("list")).toBeNull();
});

it("opens the file picker from its pieces and the hook, but not from the app's own link", async () => {
  const { host, render } = await mount(<Layout />);
  const ui = within(host);
  const choose = ui.getByRole("button", { name: messages.chooseFiles });
  expect(choose.className).toBe("mine");
  await act(async () => choose.click());
  expect(pickers).toHaveBeenCalledTimes(1);
  await act(async () => ui.getByTestId("zone").click());
  expect(pickers).toHaveBeenCalledTimes(2);
  await act(async () => ui.getByRole("button", { name: "browse" }).click());
  expect(pickers).toHaveBeenCalledTimes(3);
  await act(async () => ui.getByRole("link").click());
  expect(pickers).toHaveBeenCalledTimes(3);

  await render(<Layout disabled />);
  await act(async () => ui.getByTestId("zone").click());
  await act(async () => ui.getByRole("button", { name: "browse" }).click());
  expect(pickers).toHaveBeenCalledTimes(3);
});

it("swaps the drop zone for the file when it takes one, and says why others were left out", async () => {
  const { upload } = makeUploads();
  const { host, render } = await mount(<Layout multiple={false} upload={upload} />);
  const ui = within(host);
  await drop(ui.getByTestId("zone"), photo("a.png"));
  expect(ui.queryByTestId("zone")).toBeNull();
  expect(ui.getByText("1 full")).toBeTruthy();
  expect(ui.getByRole("button", { name: messages.chooseAnother })).toBeTruthy();

  await render(<Layout key="many" maxFiles={2} upload={upload} />);
  await drop(ui.getByTestId("zone"), photo("a.png"), photo("b.png"), photo("c.png"));
  expect(ui.getByText("msg:too-many 2")).toBeTruthy();
});

it("sends its layout from the server, and takes it over without a mismatch", async () => {
  const { upload } = makeUploads();
  const App = () => <Layout maxFileSizeInBytes={1_000_000} upload={upload} />;
  const host = document.body.appendChild(document.createElement("div"));
  host.innerHTML = renderToString(<App />);
  const ui = within(host);
  expect(ui.getByText(/^msg:limit/)).toBeTruthy();
  const problems = spyOn(console, "error").mockImplementation(() => {});
  await act(async () => {
    hydrateRoot(host, <App />, { onRecoverableError: problems });
  });
  expect(problems.mock.calls).toEqual([]);
  problems.mockRestore();
  await drop(ui.getByTestId("zone"), photo("a.png"));
  expect(ui.getByRole("listitem", { name: "a.png" })).toBeTruthy();
});
