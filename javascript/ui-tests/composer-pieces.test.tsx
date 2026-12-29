import { expect, it, mock } from "bun:test";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { act, StrictMode, useState } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { CalmLensComposer, useCalmLensComposer } from "../src/react";
import { reactMount } from "./react-mount";

const mount = reactMount();
const photo = (name: string) => new File(["x"], name, { type: "image/png" });

const Tools = ({ file = photo("added.png") }) => {
  const { value, canSubmit, addFiles, setValue } = useCalmLensComposer();
  return (
    <>
      <output>{value.length}</output>
      <button type="button" disabled={!canSubmit}>
        Ready
      </button>
      <button type="button" onClick={() => addFiles([file])}>
        Add
      </button>
      <button type="button" onClick={() => setValue("Quick reply")}>
        Suggest
      </button>
    </>
  );
};

const Layout = (props: Partial<React.ComponentProps<typeof CalmLensComposer.Root>>) => (
  <CalmLensComposer.Root label="Post" onSubmit={() => {}} {...props}>
    <CalmLensComposer.Form className="form">
      <CalmLensComposer.Box data-testid="box">
        <CalmLensComposer.Input className="text" />
      </CalmLensComposer.Box>
      <CalmLensComposer.Attachments>
        {(attachment) => (
          <CalmLensComposer.Attachment>
            <em>{attachment.file.name}</em>
            <CalmLensComposer.AttachmentRemove asChild>
              <button type="button">Drop {attachment.file.name}</button>
            </CalmLensComposer.AttachmentRemove>
          </CalmLensComposer.Attachment>
        )}
      </CalmLensComposer.Attachments>
      <CalmLensComposer.Error />
      <CalmLensComposer.Cancel data-testid="cancel" />
      <CalmLensComposer.Submit asChild>
        <button type="submit" className="mine">
          Send it
        </button>
      </CalmLensComposer.Submit>
    </CalmLensComposer.Form>
    <Tools />
  </CalmLensComposer.Root>
);

it("submits text and files from the app's own layout, and keeps them as the app renders", async () => {
  const onSubmit = mock(async () => {});
  const file = photo("dropped.png");
  const App = () => {
    const [text, setText] = useState("");
    return (
      <StrictMode>
        <Layout multiple onChange={setText} onSubmit={onSubmit} />
        <p data-testid="heard">{text}</p>
      </StrictMode>
    );
  };
  const { host } = await mount(<App />);
  const ui = within(host);
  const press = (name: string) => act(async () => ui.getByRole("button", { name }).click());
  const text = ui.getByRole<HTMLTextAreaElement>("textbox", { name: "Post" });
  expect(text.className).toBe("text");
  expect(ui.getByTestId("cancel").hidden).toBe(true);

  await press("Send it");
  expect(ui.getByRole("alert").textContent).not.toBe("");
  expect(onSubmit).not.toHaveBeenCalled();

  await act(async () => fireEvent.input(text, { target: { value: "Hello" } }));
  expect(ui.queryByRole("alert")).toBeNull();
  expect(ui.getByTestId("heard").textContent).toBe("Hello");
  expect(ui.getByRole("status").textContent).toBe("5");
  expect(text.value).toBe("Hello");

  await act(async () => {
    fireEvent.drop(ui.getByTestId("box"), { dataTransfer: { types: ["Files"], files: [file] } });
  });
  await press("Add");
  expect(ui.getAllByRole("listitem")).toHaveLength(2);
  await press("Drop added.png");
  await press("Send it");
  expect(onSubmit.mock.calls).toEqual([
    [expect.objectContaining({ text: "Hello", files: [file] })],
  ] as never);
  await waitFor(() => expect(text.value).toBe(""));
  expect(ui.queryAllByRole("listitem")).toHaveLength(0);
});

it("gives the hook its state and actions", async () => {
  const onChange = mock();
  const { host } = await mount(<Layout onChange={onChange} />);
  const ui = within(host);
  const ready = ui.getByRole<HTMLButtonElement>("button", { name: "Ready" });
  expect(ready.disabled).toBe(true);
  await act(async () => ui.getByRole("button", { name: "Suggest" }).click());
  expect(ready.disabled).toBe(false);
  expect(ui.getByRole<HTMLTextAreaElement>("textbox").value).toBe("Quick reply");
  expect(onChange.mock.calls).toEqual([["Quick reply"]]);
});

it("sends its parts from the server, and keeps what's typed before the page is ready", async () => {
  const host = document.body.appendChild(document.createElement("div"));
  const textbox = () => within(host).getByRole<HTMLTextAreaElement>("textbox", { name: "Post" });
  host.innerHTML = renderToString(<Layout defaultValue="Draft" />);
  expect(textbox().value).toBe("Draft");

  const app = <Layout />;
  host.innerHTML = renderToString(app);
  const text = textbox();
  text.value = "Typed early";
  const problems = mock();
  const error = console.error;
  console.error = problems;
  try {
    const root = await act(async () => hydrateRoot(host, app, { onRecoverableError: problems }));
    expect(text.value).toBe("Typed early");
    expect(within(host).getByRole("status").textContent).toBe("11");
    await act(async () => root.unmount());
  } finally {
    console.error = error;
  }
  expect(problems.mock.calls).toEqual([]);
});
