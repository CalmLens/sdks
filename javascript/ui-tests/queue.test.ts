import { afterEach, describe, expect, it, mock } from "bun:test";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import {
  createReviewQueue,
  type ReviewQueueItem,
  type ReviewQueueOptions,
  reviewQueueItem,
} from "../src/ui";
import { WIDGET_BINDINGS } from "./widget-mount";

let cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups) cleanup();
  cleanups = [];
});

const item = (id: string, more: Partial<ReviewQueueItem> = {}): ReviewQueueItem => ({
  id,
  type: "text",
  text: `text:${id}`,
  ...more,
});
const TEXT = {
  decideAllowed: "d:allow",
  decideBlocked: "d:block",
  noteRequired: "msg:note",
  skip: "msg:skip",
  reveal: "msg:reveal",
  retry: "msg:retry",
  emptyTitle: "msg:empty",
  loadFailed: "msg:load-failed",
  decideFailed: "msg:decide-failed",
};
const mountQueue = (options: Partial<ReviewQueueOptions>) => {
  const root = document.body.appendChild(document.createElement("div"));
  const queue = createReviewQueue(root, {
    messages: TEXT,
    load: async () => ({ items: [] }),
    onDecide: () => {},
    ...options,
  });
  cleanups.push(() => {
    queue.destroy();
    root.remove();
  });
  return { root, queue, screen: within(root) };
};
const press = (screen: ReturnType<typeof within>, name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));

describe("reviewQueueItem", () => {
  it("takes what a reviewer needs from an asset, and what your app adds", () => {
    const asset = {
      id: "asset_1",
      type: "plaintext-document",
      name: "message",
      altText: null,
      authorId: "user_1",
      classification: {
        moderation: {
          decision: "blocked",
          pendingReview: { requestedAt: 1_700_000_000_000, reason: "reported" },
        },
      },
    } as unknown as Parameters<typeof reviewQueueItem>[0];
    expect(reviewQueueItem(asset, { text: "hello", author: "Sam" })).toEqual({
      id: "asset_1",
      type: "text",
      name: "message",
      alt: undefined,
      author: "Sam",
      queuedAt: 1_700_000_000_000,
      reason: "reported",
      decision: "blocked",
      text: "hello",
    });
  });
});

describe("createReviewQueue", () => {
  it("records a decision and shows the next item", async () => {
    const onDecide = mock(async () => {});
    const { screen } = mountQueue({
      load: async () => ({ items: [item("a", { decision: "blocked" }), item("b")] }),
      onDecide,
    });
    await screen.findByText("text:a");
    press(screen, "d:block");
    await screen.findByText("text:b");
    expect(onDecide).toHaveBeenCalledWith(expect.objectContaining({ id: "a" }), {
      decision: "blocked",
      note: "",
    });
    expect(screen.queryByText("text:a")).toBeNull();
  });

  it("asks for a note when the decision changes, then sends it", async () => {
    const onDecide = mock(async () => {});
    const { screen } = mountQueue({
      load: async () => ({ items: [item("a", { decision: "blocked" })] }),
      onDecide,
    });
    await screen.findByText("text:a");
    press(screen, "d:allow");
    expect(screen.getByRole("alert").textContent).toBe("msg:note");
    expect(onDecide).not.toHaveBeenCalled();
    const note = screen.getByRole("textbox") as HTMLTextAreaElement;
    expect(document.activeElement).toBe(note);
    note.value = " a joke between friends ";
    fireEvent.input(note);
    press(screen, "d:allow");
    await screen.findByText("msg:empty");
    expect(onDecide).toHaveBeenCalledWith(expect.objectContaining({ id: "a" }), {
      decision: "allowed",
      note: "a joke between friends",
    });
  });

  it("keeps the item and the note when the decision can't be saved", async () => {
    const { screen } = mountQueue({
      load: async () => ({ items: [item("a")] }),
      onDecide: () => Promise.reject(undefined),
    });
    await screen.findByText("text:a");
    const note = screen.getByRole("textbox") as HTMLTextAreaElement;
    note.value = "why";
    fireEvent.input(note);
    press(screen, "d:block");
    expect((await screen.findByRole("alert")).textContent).toBe("msg:decide-failed");
    screen.getByText("text:a");
    expect(note.value).toBe("why");
  });

  it("doesn't put a picture in the page until the reviewer asks for it", async () => {
    const url = "https://cdn.example.com/a.jpg";
    const { root, screen } = mountQueue({
      load: async () => ({ items: [item("a", { type: "image", url, alt: "A photo" }), item("b")] }),
    });
    await screen.findByRole("button", { name: "msg:reveal" });
    expect(root.innerHTML).not.toContain(url);
    press(screen, "msg:reveal");
    expect(screen.getByRole("img", { name: "A photo" }).getAttribute("src")).toBe(url);
  });

  it("puts a skipped item at the back", async () => {
    const { screen } = mountQueue({ load: async () => ({ items: [item("a"), item("b")] }) });
    await screen.findByText("text:a");
    press(screen, "msg:skip");
    screen.getByText("text:b");
    press(screen, "msg:skip");
    screen.getByText("text:a");
  });

  it("reads the next page before the queue runs out, leaving out what was just decided", async () => {
    const pages: Record<string, { items: ReviewQueueItem[]; nextCursor?: string }> = {
      first: { items: [item("a"), item("b")], nextCursor: "2" },
      "2": { items: [item("a"), item("c")] },
    };
    const load = mock(async (cursor?: string) => pages[cursor ?? "first"]!);
    const { screen } = mountQueue({ load });
    await screen.findByText("text:a");
    press(screen, "d:block");
    await screen.findByText("text:b");
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    expect(load.mock.calls[1]?.[0]).toBe("2");
    press(screen, "d:block");
    await screen.findByText("text:c");
    press(screen, "d:block");
    await screen.findByText("msg:empty");
  });

  it("offers to try again when the queue can't be read", async () => {
    let works = false;
    const { screen } = mountQueue({
      load: () => (works ? Promise.resolve({ items: [item("a")] }) : Promise.reject(undefined)),
    });
    await screen.findByText("msg:load-failed");
    works = true;
    press(screen, "msg:retry");
    await screen.findByText("text:a");
  });
});

for (const { name, mount } of WIDGET_BINDINGS) {
  it(`${name}: reads the queue once, and again on reload`, async () => {
    const load = mock(async () => ({ items: [item("a")] }));
    const options = { load, onDecide: () => {} };
    const queue = await mount("CalmLensReviewQueue", options);
    cleanups.push(queue.unmount);
    await within(queue.container).findByText("text:a");
    await queue.update({ ...options, noteMaxLength: 10 });
    expect(load).toHaveBeenCalledTimes(1);
    await queue.call("reload");
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  });
}
