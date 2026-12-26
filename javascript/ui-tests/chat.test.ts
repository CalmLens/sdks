import { afterEach, describe, expect, it, mock } from "bun:test";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import {
  type ChatItem,
  type ChatOptions,
  chatItemState,
  createChat,
  renderChatPreview,
} from "../src/ui";
import { WIDGET_BINDINGS } from "./widget-mount";

let cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups) cleanup();
  cleanups = [];
});

const sentAt = new Date("2026-03-01T10:00:00Z");
const from = (id: string, more: Partial<ChatItem> = {}): ChatItem => ({
  id,
  author: { name: "Sam" },
  text: `text:${id}`,
  sentAt,
  ...more,
});
const mine = (id: string, more: Partial<ChatItem> = {}) =>
  from(id, { mine: true, author: undefined, ...more });

const mountChat = (options: ChatOptions) => {
  const root = document.body.appendChild(document.createElement("div"));
  const chat = createChat(root, options);
  cleanups.push(() => {
    chat.destroy();
    root.remove();
  });
  return { root, chat, screen: within(root) };
};

const write = (root: HTMLElement, text: string) => {
  const box = within(root).getByRole("textbox") as HTMLTextAreaElement;
  box.value = text;
  fireEvent.input(box);
  return box;
};

describe("chatItemState", () => {
  it("delivers only messages with a final decision that lets this reader see them", () => {
    const status = (decision: Parameters<typeof chatItemState>[0], ageConfirmed = false) =>
      chatItemState(decision, { ageConfirmed }).status;
    expect(status("allowed")).toBe("sent");
    expect(status("limited")).toBe("sent");
    expect(status("age-restricted")).toBe("refused");
    expect(status("age-restricted", true)).toBe("sent");
    expect(status("blocked")).toBe("refused");
    expect(status("purged")).toBe("refused");
    expect(status("pending")).toBe("held");
    expect(status(undefined)).toBe("held");
  });

  it("covers a limited message for whoever receives it, not for its author", () => {
    expect(chatItemState("limited").covered).toBe(true);
    expect(chatItemState("limited", { mine: true }).covered).toBe(false);
    expect(chatItemState("age-restricted", { ageConfirmed: true }).covered).toBe(true);
  });
});

it("keeps names, labels and messages as text in the server-rendered chat", () => {
  const hostile = `"><img src=x onerror="alert(1)">`;
  const root = document.createElement("div");
  root.innerHTML = renderChatPreview({
    label: hostile,
    items: [from("one", { text: hostile, author: { name: hostile } })],
  });
  expect(root.querySelector("img")).toBeNull();
  // The author, and the message
  expect(
    within(within(root).getByRole("log", { name: hostile })).getAllByText(hostile),
  ).toHaveLength(2);
});

describe("createChat", () => {
  it("shows the reader their own undelivered messages, and never someone else's", () => {
    const { screen } = mountChat({
      items: [
        from("theirs-held", { status: "held" }),
        from("theirs-refused", { status: "refused" }),
        from("theirs-sent"),
        mine("mine-held", { status: "held" }),
        mine("mine-refused", { status: "refused" }),
      ],
      messages: { held: "msg:held", refused: "msg:refused" },
    });
    expect(screen.queryByText("text:theirs-held")).toBeNull();
    expect(screen.queryByText("text:theirs-refused")).toBeNull();
    screen.getByText("text:theirs-sent");
    const held = screen.getByText("text:mine-held").closest("li") as HTMLElement;
    within(held).getByText("msg:held");
    const refused = screen.getByText("text:mine-refused").closest("li") as HTMLElement;
    within(refused).getByText("msg:refused");
  });

  it("keeps a covered message's text out of the page until the reader asks for it", async () => {
    const onReveal = mock(async () => ({ text: "from the server" }));
    const { root, screen } = mountChat({
      items: [from("a", { covered: true, text: "too soon" })],
      messages: { reveal: "msg:reveal" },
      onReveal,
    });
    expect(root.innerHTML).not.toContain("too soon");
    fireEvent.click(screen.getByRole("button", { name: "msg:reveal" }));
    const shown = await screen.findByText("from the server");
    expect(onReveal).toHaveBeenCalledTimes(1);
    expect(document.activeElement?.contains(shown)).toBe(true);
  });

  it("keeps a message covered, with the reason, when showing it fails", async () => {
    const { screen } = mountChat({
      items: [from("a", { covered: true })],
      messages: { reveal: "msg:reveal", revealFailed: "msg:failed" },
      onReveal: () => Promise.reject(undefined),
    });
    fireEvent.click(screen.getByRole("button", { name: "msg:reveal" }));
    expect((await screen.findByRole("alert")).textContent).toBe("msg:failed");
    screen.getByRole("button", { name: "msg:reveal" });
    expect(screen.queryByText("text:a")).toBeNull();
  });

  it("sends with Enter, but not with Shift+Enter or while composing characters", async () => {
    const onSend = mock(async () => {});
    const { root } = mountChat({ items: [], onSend });
    const box = write(root, "hello");
    fireEvent.keyDown(box, { key: "Enter", shiftKey: true });
    fireEvent.keyDown(box, { key: "Enter", isComposing: true });
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(1));
    expect((onSend.mock.calls as unknown as [{ text: string }][])[0]?.[0].text).toBe("hello");
    await waitFor(() => expect(box.value).toBe(""));
  });

  it("keeps what was written when sending fails, and shows why", async () => {
    const { root, screen } = mountChat({
      items: [],
      onSend: () => Promise.reject(new Error("offline")),
    });
    const box = write(root, "hello");
    fireEvent.keyDown(box, { key: "Enter" });
    expect((await screen.findByRole("alert")).textContent).toContain("offline");
    expect(box.value).toBe("hello");
  });

  it("keeps what is typed while the last message is still sending", async () => {
    let finish = () => {};
    const { root } = mountChat({
      items: [],
      onSend: () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    });
    const box = write(root, "first");
    fireEvent.keyDown(box, { key: "Enter" });
    write(root, "second");
    finish();
    await Bun.sleep(10);
    expect(box.value).toBe("second");
  });

  it("offers to send a failed message again, and nothing else", async () => {
    const onRetry = mock(() => {});
    const failed = mine("failed", { status: "failed" });
    const { screen } = mountChat({
      items: [mine("refused", { status: "refused" }), failed],
      messages: { retry: "msg:retry" },
      onRetry,
    });
    fireEvent.click(screen.getByRole("button", { name: "msg:retry" }));
    await waitFor(() => expect(onRetry).toHaveBeenCalledWith(failed));
  });

  it("reports someone else's message, never the reader's own", () => {
    const onReport = mock(() => {});
    const theirs = from("theirs");
    const { screen } = mountChat({
      items: [mine("mine"), theirs],
      messages: { report: "report:{name}" },
      onReport,
    });
    fireEvent.click(screen.getByRole("button", { name: "report:Sam" }));
    expect(onReport).toHaveBeenCalledWith(theirs);
  });

  it("doesn't load an unsafe address as a picture or link", () => {
    const { root } = mountChat({
      items: [
        from("a", {
          attachments: [
            { type: "file", url: "javascript:alert(1)", name: "x" },
            { type: "image", url: "https://cdn.example.com/a.png", alt: "A lake" },
          ],
        }),
      ],
    });
    expect(root.querySelector("a")).toBeNull();
    expect(within(root).getByRole("img", { name: "A lake" }).getAttribute("src")).toBe(
      "https://cdn.example.com/a.png",
    );
  });

  it("says who is typing", () => {
    const options: ChatOptions = { items: [], messages: { typing: "typing:{name}" } };
    const { chat, screen } = mountChat(options);
    chat.update({ ...options, typing: ["Sam"] });
    expect(screen.getByRole("status").textContent).toBe("typing:Sam");
  });

  it("tells your chat service the reader is typing, without repeating it for every key", () => {
    const onTyping = mock(() => {});
    const { root } = mountChat({ items: [], onSend: () => {}, onTyping });
    write(root, "h");
    write(root, "he");
    expect(onTyping).toHaveBeenCalledTimes(1);
  });
});

for (const { name, mount } of WIDGET_BINDINGS) {
  it(`${name}: shows new messages, sends, and cleans up`, async () => {
    const onSend = mock(async () => {});
    const options = { items: [from("one")], onSend };
    const chat = await mount("CalmLensChat", options);
    const screen = within(chat.container);
    screen.getByText("text:one");
    const box = write(chat.container, "draft");
    await chat.update({ ...options, items: [from("one"), from("two")] });
    await screen.findByText("text:two");
    expect(box.value).toBe("draft");
    chat.call("focus");
    expect(document.activeElement).toBe(box);
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(1));
    chat.unmount();
    expect(document.querySelector('[data-cl-part="chat-log"]')).toBeNull();
  });
}
