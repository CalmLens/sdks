import { expect, it, mock, spyOn } from "bun:test";
import { fireEvent, within } from "@testing-library/dom";
import { act, type ComponentProps, StrictMode, useState } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { CalmLensAsset, useCalmLensAsset } from "../src/react";
import { reactMount } from "./react-mount";

const mount = reactMount();
const SRC = "https://cdn.calmlens.com/v1/assets/proj_1/ast_1";
const messages = { reveal: "msg:reveal", unavailable: "msg:unavailable" };
const makeInfo = (availability: string, kind = "image") =>
  ({
    id: "ast_1",
    projectId: "proj_1",
    type: kind,
    availability,
    content: { rendered: { kind, width: 400, height: 300 } },
  }) as unknown as NonNullable<ComponentProps<typeof CalmLensAsset.Root>["info"]>;

const Mine = () => {
  const { view, status, play, pause } = useCalmLensAsset();
  return (
    <>
      <output>{`${view.kind} ${status}`}</output>
      <button type="button" onClick={() => play()}>
        play
      </button>
      <button type="button" onClick={pause}>
        pause
      </button>
    </>
  );
};
const Layout = ({
  hidden,
  ...props
}: Partial<ComponentProps<typeof CalmLensAsset.Root>> & { hidden?: boolean }) => (
  <CalmLensAsset.Root src={SRC} alt="A cat" messages={messages} {...props}>
    {!hidden && (
      <CalmLensAsset.Content asChild>
        <section className="mine" />
      </CalmLensAsset.Content>
    )}
    <CalmLensAsset.AgeGate data-testid="gate">
      <CalmLensAsset.Reveal>I'm old enough</CalmLensAsset.Reveal>
    </CalmLensAsset.AgeGate>
    <CalmLensAsset.Unavailable data-testid="unavailable" />
    <Mine />
  </CalmLensAsset.Root>
);

it("shows an image in a layout of the app's own, also one the app shows later", async () => {
  const onLoad = mock();
  const layout = (hidden: boolean, availability = "available") => (
    <StrictMode>
      <Layout info={makeInfo(availability)} onLoad={onLoad} hidden={hidden} />
    </StrictMode>
  );
  const { host, render } = await mount(layout(true));
  const ui = within(host);
  expect(ui.queryByRole("img")).toBeNull();
  await render(layout(false));
  const image = ui.getByRole("img", { name: "A cat" });
  expect(image.closest(".mine")).toBeTruthy();
  expect(ui.getByText("image loading")).toBeTruthy();
  await act(async () => fireEvent.load(image));
  expect(ui.getByText("image loaded")).toBeTruthy();
  expect(onLoad).toHaveBeenCalledTimes(1);
  expect(ui.queryByTestId("unavailable")).toBeNull();

  await render(layout(false, "unavailable"));
  expect(ui.getByTestId("unavailable").textContent).toBe(messages.unavailable);
  expect(ui.queryByRole("img", { name: "A cat" })).toBeNull();
});

it("keeps age-restricted content back until the app says the viewer's old enough", async () => {
  const App = () => {
    const [confirmed, setConfirmed] = useState(false);
    return (
      <Layout
        info={makeInfo(confirmed ? "available" : "age-restricted")}
        onAgeConfirmRequest={() => setConfirmed(true)}
      />
    );
  };
  const { host } = await mount(<App />);
  const ui = within(host);
  expect(ui.queryByRole("img", { name: "A cat" })).toBeNull();
  await act(async () => ui.getByRole("button", { name: "I'm old enough" }).click());
  expect(ui.getByRole("img", { name: "A cat" })).toBeTruthy();
  expect(ui.queryByTestId("gate")).toBeNull();
});

it("plays and pauses video from the app's own buttons", async () => {
  const play = spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  const pause = spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  try {
    const { host } = await mount(<Layout info={makeInfo("available", "video")} />);
    const ui = within(host);
    pause.mockClear();
    await act(async () => ui.getByRole("button", { name: "play" }).click());
    expect(play).toHaveBeenCalledTimes(1);
    await act(async () => ui.getByRole("button", { name: "pause" }).click());
    expect(pause).toHaveBeenCalledTimes(1);
  } finally {
    play.mockRestore();
    pause.mockRestore();
  }
});

it("sends the content from the server, and takes it over without a mismatch", async () => {
  const App = () => <Layout info={makeInfo("available")} />;
  const host = document.body.appendChild(document.createElement("div"));
  host.innerHTML = renderToString(<App />);
  const image = within(host).getByRole("img", { name: "A cat" });
  const problems = spyOn(console, "error").mockImplementation(() => {});
  await act(async () => {
    hydrateRoot(host, <App />, { onRecoverableError: problems });
  });
  expect(problems.mock.calls).toEqual([]);
  problems.mockRestore();
  expect(within(host).getByRole("img", { name: "A cat" })).toBe(image);
  await act(async () => fireEvent.load(image));
  expect(within(host).getByText("image loaded")).toBeTruthy();
});
