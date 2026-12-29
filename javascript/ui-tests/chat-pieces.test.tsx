import { expect, it, mock } from "bun:test";
import { within } from "@testing-library/dom";
import { act, StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { CalmLensChat, type ChatItem, useCalmLensChat } from "../src/react";
import { reactMount } from "./react-mount";

const mount = reactMount();
const sentAt = "2026-01-02T10:00:00Z";
const items: ChatItem[] = [
  { id: "1", author: { name: "Sam" }, text: "Hello", sentAt },
  { id: "2", author: { name: "Sam" }, covered: true, sentAt },
  { id: "3", mine: true, text: "Hi", status: "failed", sentAt },
];

const Count = () => <output>{useCalmLensChat().items.length}</output>;
const Layout = (props: Partial<React.ComponentProps<typeof CalmLensChat.Root>>) => (
  <CalmLensChat.Root items={items} onSend={() => {}} {...props}>
    <Count />
    <CalmLensChat.Log className="log">
      <CalmLensChat.List>
        {(item) => (
          <CalmLensChat.Item className={item.mine ? "mine" : "theirs"}>
            <CalmLensChat.Bubble />
            <CalmLensChat.React asChild>
              <button type="button">React to {item.id}</button>
            </CalmLensChat.React>
            <CalmLensChat.ReactionChoices />
            <CalmLensChat.Note />
          </CalmLensChat.Item>
        )}
      </CalmLensChat.List>
      <CalmLensChat.Empty />
    </CalmLensChat.Log>
    <CalmLensChat.Composer />
  </CalmLensChat.Root>
);

it("works in a layout of the app's own", async () => {
  const onReveal = mock(async () => ({ text: "The hidden part" }));
  const onReact = mock();
  const onRetry = mock();
  const chat = (more: ChatItem[] = []) => (
    <StrictMode>
      <Layout items={[...items, ...more]} {...{ onReveal, onReact, onRetry }} />
    </StrictMode>
  );
  const { host, render } = await mount(chat());
  const ui = within(host);
  const messages = () => within(ui.getByRole("log")).getAllByRole("listitem");
  expect(messages().map(({ className }) => className)).toEqual(["theirs", "theirs", "mine"]);
  expect(ui.getAllByRole("textbox")).toHaveLength(1);

  await act(async () =>
    within(messages()[1]!).getByRole("button", { name: "Show message" }).click(),
  );
  expect(within(messages()[1]!).getByText("The hidden part")).toBeTruthy();

  await act(async () => ui.getByRole("button", { name: "React to 1" }).click());
  await act(async () => ui.getByRole("button", { name: "Love" }).click());
  expect(onReact.mock.calls[0]).toEqual([items[0], "❤️"]);

  await act(async () => within(messages()[2]!).getByRole("button").click());
  expect(onRetry).toHaveBeenCalledTimes(1);

  await render(chat([{ id: "4", mine: true, text: "Still there?", sentAt }]));
  expect(messages()).toHaveLength(4);
  expect(ui.getByText("4", { selector: "output" })).toBeTruthy();
});

it("sends the messages and the message box from the server", () => {
  const host = document.body.appendChild(document.createElement("div"));
  host.innerHTML = renderToString(<Layout />);
  expect(within(host).getByText("Hello")).toBeTruthy();
  expect(within(host).getAllByRole("textbox")).toHaveLength(1);
});
