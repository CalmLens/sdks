import { expect, it, mock } from "bun:test";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { act, StrictMode } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { CalmLensReviewQueue, type ReviewQueueItem, useCalmLensReviewQueue } from "../src/react";
import { reactMount } from "./react-mount";

const mount = reactMount();
const items: ReviewQueueItem[] = [
  { id: "a", type: "text", text: "First post", decision: "blocked" },
  { id: "b", type: "image", url: "https://cdn.example.com/b.jpg", alt: "Second post" },
  { id: "c", type: "text", text: "Third post" },
];

const Waiting = () => {
  const { item, items: all, covered } = useCalmLensReviewQueue();
  return <output>{`${item?.id ?? "none"} ${all.length} ${covered}`}</output>;
};
const Layout = (props: Partial<React.ComponentProps<typeof CalmLensReviewQueue.Root>>) => (
  <CalmLensReviewQueue.Root load={async () => ({ items })} onDecide={() => {}} {...props}>
    <Waiting />
    <CalmLensReviewQueue.Title />
    <CalmLensReviewQueue.Content className="post" />
    <label>
      Why?{" "}
      <CalmLensReviewQueue.Note asChild>
        <textarea className="mine" />
      </CalmLensReviewQueue.Note>
    </label>
    <CalmLensReviewQueue.Error />
    <CalmLensReviewQueue.Decisions>
      {(decision) => <CalmLensReviewQueue.Decide>Make it {decision}</CalmLensReviewQueue.Decide>}
    </CalmLensReviewQueue.Decisions>
    <CalmLensReviewQueue.Skip />
    <CalmLensReviewQueue.Status />
  </CalmLensReviewQueue.Root>
);

it("reviews items in a layout of the app's own", async () => {
  const onDecide = mock(async () => {});
  const load = mock(async () => ({ items }));
  const queue = (noteMaxLength: number) => (
    <StrictMode>
      <Layout {...{ load, onDecide, noteMaxLength }} decisions={["allowed", "blocked"]} />
    </StrictMode>
  );
  const { host, render } = await mount(queue(100));
  const ui = within(host);
  const press = (name: string | RegExp) =>
    act(async () => ui.getByRole("button", { name }).click());
  expect(ui.getByText("First post")).toBeTruthy();
  expect(ui.getAllByRole("button", { name: /Make it/ })).toHaveLength(2);

  await press("Make it allowed");
  expect(onDecide).not.toHaveBeenCalled();
  expect(ui.getByRole("alert")).toBeTruthy();
  const note = ui.getByRole<HTMLTextAreaElement>("textbox", { name: "Why?" });
  expect(document.activeElement).toBe(note);
  await act(async () => fireEvent.input(note, { target: { value: " a joke " } }));
  expect(ui.queryByRole("alert")).toBeNull();

  const loads = load.mock.calls.length;
  await render(queue(200));
  expect(load).toHaveBeenCalledTimes(loads);
  expect(note.value).toBe(" a joke ");
  expect(note.maxLength).toBe(200);

  await press("Make it allowed");
  expect((onDecide.mock.calls as unknown[][])[0]).toEqual([
    items[0],
    { decision: "allowed", note: "a joke" },
  ]);
  expect((onDecide.mock.calls as unknown[][])[0]![0]).toBe(items[0]);
  expect(note.value).toBe("");
  expect(ui.getByText("b 2 true")).toBeTruthy();
  await waitFor(() => expect(document.activeElement).toBe(ui.getByRole("heading")));

  await press("Show it");
  expect(ui.getByRole("img", { name: "Second post" })).toBeTruthy();
  await press("Make it blocked");
  await press("Make it blocked");
  expect(ui.getByText("none 0 false")).toBeTruthy();
  expect(ui.queryByRole("textbox")).toBeNull();
  await press("Check again");
  expect(load).toHaveBeenCalledTimes(loads + 1);
});

it("sends its first page from the server, and takes it over without a mismatch", async () => {
  const App = () => <Layout initialPage={{ items }} />;
  const host = document.body.appendChild(document.createElement("div"));
  host.innerHTML = renderToString(<App />);
  expect(within(host).getByText("First post")).toBeTruthy();
  const problems = mock();
  const error = console.error;
  console.error = problems;
  try {
    const root = await act(async () =>
      hydrateRoot(host, <App />, { onRecoverableError: problems }),
    );
    expect(within(host).getByText("First post")).toBeTruthy();
    await act(async () => root.unmount());
  } finally {
    console.error = error;
  }
  expect(problems.mock.calls).toEqual([]);
});
