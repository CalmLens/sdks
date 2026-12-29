import { afterEach, beforeEach, expect, it, mock, spyOn } from "bun:test";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { act, StrictMode, useState } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { CalmLensCropper, type ImageCrop, useCalmLensCropper } from "../src/react";
import { reactMount } from "./react-mount";

const mount = reactMount();
const SRC = "https://cdn.example.com/photo.jpg";
const messages = {
  cropArea: "msg:area",
  cropFailed: "msg:failed",
  cropFlip: "msg:flip",
  cropRotate: "msg:rotate",
  cropShape: "msg:shape",
  cropZoom: "msg:zoom",
};

const restore: (() => void)[] = [];
beforeEach(() => {
  const image = HTMLImageElement.prototype;
  const decode = spyOn(image, "decode").mockResolvedValue(undefined);
  restore.push(() => decode.mockRestore());
  for (const [name, value] of Object.entries({ naturalWidth: 400, naturalHeight: 300 })) {
    const own = Object.getOwnPropertyDescriptor(image, name)!;
    Object.defineProperty(image, name, { configurable: true, get: () => value });
    restore.push(() => Object.defineProperty(image, name, own));
  }
});
afterEach(() => {
  for (const undo of restore.splice(0)) undo();
});

const Mine = () => {
  const { status, crop, zoom, setZoom, reset } = useCalmLensCropper();
  return (
    <>
      <output>{status === "ready" ? `${crop?.width}x${crop?.height} at ${zoom}` : status}</output>
      <button type="button" onClick={() => setZoom(2)}>
        closer
      </button>
      <button type="button" onClick={reset}>
        again
      </button>
    </>
  );
};
const Layout = (props: Partial<React.ComponentProps<typeof CalmLensCropper.Root>>) => (
  <CalmLensCropper.Root src={SRC} messages={messages} {...props}>
    <CalmLensCropper.Shapes>
      {({ aspectRatio, shape }) => (
        <CalmLensCropper.Shape>
          {aspectRatio ? `${shape} ${aspectRatio}` : shape}
        </CalmLensCropper.Shape>
      )}
    </CalmLensCropper.Shapes>
    <CalmLensCropper.Frame className="photo" />
    <CalmLensCropper.Rotate asChild>
      <button type="button" className="mine">
        Turn it
      </button>
    </CalmLensCropper.Rotate>
    <CalmLensCropper.Zoom />
    <CalmLensCropper.Reset />
    <CalmLensCropper.Error />
    <Mine />
  </CalmLensCropper.Root>
);

it("crops in a layout of the app's own, and keeps up as the app passes the crop back", async () => {
  const onChange = mock();
  const App = () => {
    const [value, setValue] = useState<ImageCrop>();
    return (
      <Layout
        value={value}
        onChange={(crop) => {
          onChange(crop);
          setValue(crop);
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
  await ui.findByText("400x300 at 1");
  const area = ui.getByRole("group", { name: messages.cropArea });
  expect(area.closest(".photo")).toBeTruthy();
  expect(onChange).not.toHaveBeenCalled();

  await act(async () => fireEvent.keyDown(area, { key: "ArrowLeft", shiftKey: true }));
  expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ width: 392, height: 300 }));
  await act(async () => fireEvent.keyDown(area, { key: "ArrowRight" }));
  expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ x: 8, width: 392 }));

  const turn = ui.getByRole("button", { name: "Turn it" });
  expect(turn.className).toBe("mine");
  await act(async () => turn.click());
  expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ rotate: 90 }));

  const square = ui.getByRole("button", { name: "rectangle 1" });
  await act(async () => square.click());
  expect(square.getAttribute("aria-pressed")).toBe("true");
  expect(ui.getByText("300x300 at 1")).toBeTruthy();

  await act(async () => ui.getByRole("button", { name: "closer" }).click());
  const zoom = ui.getByRole<HTMLInputElement>("slider", { name: messages.cropZoom });
  expect(zoom.value).toBe("2");
  await act(async () => fireEvent.input(zoom, { target: { value: "3" } }));
  expect(ui.getByText("300x300 at 3")).toBeTruthy();

  await act(async () => ui.getByRole("button", { name: "again" }).click());
  expect(onChange).toHaveBeenLastCalledWith(
    expect.objectContaining({ x: 0, y: 0, width: 400, height: 300, rotate: 0 }),
  );
  expect(ui.queryByRole("button", { name: "Reset" })).toBeNull();
});

it("says when the image can't be shown, and shows the next one", async () => {
  spyOn(HTMLImageElement.prototype, "decode").mockRejectedValueOnce(new Error("no"));
  const { host, render } = await mount(<Layout />);
  const ui = within(host);
  await ui.findByText(messages.cropFailed);
  expect(ui.queryByRole("button", { name: "Turn it" })).toBeNull();
  await render(<Layout src={`${SRC}?2`} />);
  await ui.findByRole("group", { name: messages.cropArea });
  expect(ui.queryByText(messages.cropFailed)).toBeNull();
});

it("can't be changed while disabled", async () => {
  const onChange = mock();
  const { host } = await mount(<Layout disabled onChange={onChange} />);
  const ui = within(host);
  await ui.findByText("400x300 at 1");
  expect(ui.getByRole<HTMLButtonElement>("button", { name: "Turn it" }).disabled).toBe(true);
  await act(async () => ui.getByRole("button", { name: "closer" }).click());
  expect(ui.getByText("400x300 at 1")).toBeTruthy();
  expect(onChange).not.toHaveBeenCalled();
});

it("sends the image and its buttons from the server, and takes them over without a mismatch", async () => {
  const host = document.body.appendChild(document.createElement("div"));
  host.innerHTML = renderToString(<Layout />);
  expect(host.querySelector<HTMLImageElement>(".photo img")!.src).toBe(SRC);
  const turn = within(host).getByText<HTMLButtonElement>("Turn it");
  expect(turn.disabled).toBe(true);
  const problems = spyOn(console, "error").mockImplementation(() => {});
  await act(async () => {
    hydrateRoot(host, <Layout />, { onRecoverableError: problems });
  });
  await waitFor(() => expect(turn.disabled).toBe(false));
  expect(problems.mock.calls).toEqual([]);
  problems.mockRestore();
});
