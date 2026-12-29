import { expect, it, mock } from "bun:test";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { act, StrictMode } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { CalmLensReportDialog, useCalmLensReportDialog } from "../src/react";
import { reactMount } from "./react-mount";

const mount = reactMount();
const reasons = [
  { id: "spam", label: "Spam" },
  { id: "other", label: "Something else", noteRequired: true },
];

const Trigger = () => {
  const { show, open, done } = useCalmLensReportDialog();
  return (
    <>
      <button type="button" onClick={() => show("post_1")}>
        Report this post
      </button>
      <output>{done ? "sent" : open ? "open" : "closed"}</output>
    </>
  );
};
const Fields = () => (
  <>
    <CalmLensReportDialog.Form>
      <CalmLensReportDialog.Title>Tell us more</CalmLensReportDialog.Title>
      <CalmLensReportDialog.Reasons>
        {(reason) => (
          <CalmLensReportDialog.Reason>
            <CalmLensReportDialog.ReasonInput />
            <b>{reason.label}</b>
          </CalmLensReportDialog.Reason>
        )}
      </CalmLensReportDialog.Reasons>
      <CalmLensReportDialog.Note />
      <CalmLensReportDialog.Error />
      <CalmLensReportDialog.Cancel>Never mind</CalmLensReportDialog.Cancel>
      <CalmLensReportDialog.Submit asChild>
        <button type="submit">Send it</button>
      </CalmLensReportDialog.Submit>
    </CalmLensReportDialog.Form>
    <CalmLensReportDialog.Thanks>
      <CalmLensReportDialog.Close>All done</CalmLensReportDialog.Close>
    </CalmLensReportDialog.Thanks>
  </>
);
type Props = React.ComponentProps<typeof CalmLensReportDialog.Root>;
const Layout = (props: Props) => (
  <CalmLensReportDialog.Root reasons={reasons} {...props}>
    <Trigger />
    <CalmLensReportDialog.Dialog className="mine">
      <Fields />
    </CalmLensReportDialog.Dialog>
  </CalmLensReportDialog.Root>
);

it("reports from a dialog of the app's own", async () => {
  const onReport = mock(async () => {});
  const onClose = mock();
  const app = (noteMaxLength: number) => (
    <StrictMode>
      <Layout {...{ onReport, onClose, noteMaxLength }} />
    </StrictMode>
  );
  const { host, render } = await mount(app(100));
  const ui = within(host);
  const press = (name: string) => act(async () => ui.getByRole("button", { name }).click());
  const dialog = host.querySelector("dialog")!;
  const showModal = mock(dialog.showModal.bind(dialog));
  dialog.showModal = showModal;
  expect(dialog.open).toBe(false);

  await press("Report this post");
  expect(showModal).toHaveBeenCalledTimes(1);
  expect(ui.getByText("open")).toBeTruthy();
  await press("Send it");
  expect(ui.getByRole("alert")).toBeTruthy();
  const [spam, other] = ui.getAllByRole<HTMLInputElement>("radio");
  expect(document.activeElement).toBe(spam!);
  await act(async () => other!.click());
  await press("Send it");
  const note = ui.getByRole<HTMLTextAreaElement>("textbox");
  expect(document.activeElement).toBe(note);
  await act(async () => fireEvent.input(note, { target: { value: "It's a copy" } }));

  await render(app(200));
  expect(dialog.open).toBe(true);
  expect(ui.getByRole<HTMLInputElement>("radio", { name: "Something else" }).checked).toBe(true);
  expect(note.value).toBe("It's a copy");

  await press("Send it");
  expect((onReport.mock.calls as unknown[][])[0]).toEqual([
    { reason: "other", note: "It's a copy", subject: "post_1" },
  ]);
  expect(ui.getByText("sent")).toBeTruthy();
  expect(ui.queryByRole("textbox")).toBeNull();
  await waitFor(() =>
    expect(document.activeElement).toBe(ui.getByRole("button", { name: "All done" })),
  );
  await press("All done");
  expect(dialog.open).toBe(false);
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));

  await press("Report this post");
  expect(ui.getByRole<HTMLTextAreaElement>("textbox").value).toBe("");
  await press("Never mind");
  expect(dialog.open).toBe(false);
});

it("reports from a form in the page, with no dialog", async () => {
  const onReport = mock(async () => {});
  const onClose = mock();
  const { host } = await mount(
    <CalmLensReportDialog.Root subject="post_2" {...{ reasons, onReport, onClose }}>
      <Fields />
    </CalmLensReportDialog.Root>,
  );
  const ui = within(host);
  await act(async () => ui.getByRole("radio", { name: "Spam" }).click());
  await act(async () => ui.getByRole("button", { name: "Send it" }).click());
  expect((onReport.mock.calls as unknown[][])[0]).toEqual([
    { reason: "spam", note: "", subject: "post_2" },
  ]);
  await act(async () => ui.getByRole("button", { name: "All done" }).click());
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("sends an open dialog from the server, and makes it a modal one without a mismatch", async () => {
  const App = () => <Layout open />;
  const host = document.body.appendChild(document.createElement("div"));
  host.innerHTML = renderToString(<App />);
  const dialog = host.querySelector("dialog")!;
  expect(dialog.open).toBe(true);
  const showModal = mock(dialog.showModal.bind(dialog));
  dialog.showModal = showModal;
  const problems = mock();
  const error = console.error;
  console.error = problems;
  try {
    const root = await act(async () =>
      hydrateRoot(host, <App />, { onRecoverableError: problems }),
    );
    expect(showModal).toHaveBeenCalledTimes(1);
    expect(dialog.open).toBe(true);
    await act(async () => root.unmount());
  } finally {
    console.error = error;
  }
  expect(problems.mock.calls).toEqual([]);
});
