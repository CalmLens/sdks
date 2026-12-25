import { afterEach, describe, expect, it, mock } from "bun:test";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import {
  createPhotoEditor,
  type EditorPhoto,
  editorPhotoStatus,
  type PhotoEditorOptions,
} from "../src/ui";
import { WIDGET_BINDINGS } from "./widget-mount";

let cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups) cleanup();
  cleanups = [];
});

const photo = (id: string, more: Partial<EditorPhoto> = {}): EditorPhoto => ({
  id,
  url: `https://cdn.example.com/${id}.jpg`,
  alt: id,
  ...more,
});
const TEXT = {
  add: "msg:add",
  addMain: "msg:add",
  remove: "remove:{number}",
  earlier: "earlier:{number}",
  later: "later:{number}",
  moved: "moved:{number}/{total}",
  refused: "msg:refused",
  moveFailed: "msg:move-failed",
};
const mountEditor = (options: PhotoEditorOptions) => {
  const root = document.body.appendChild(document.createElement("div"));
  const editor = createPhotoEditor(root, { messages: TEXT, ...options });
  cleanups.push(() => {
    editor.destroy();
    root.remove();
  });
  return { root, editor, screen: within(root) };
};
const order = (root: HTMLElement) =>
  within(root)
    .getAllByRole("img")
    .map((image) => image.getAttribute("alt"));
const pick = (root: HTMLElement, files: File[]) => {
  const input = root.querySelector('input[type="file"]') as HTMLInputElement;
  Object.defineProperty(input, "files", { value: files, configurable: true });
  fireEvent.change(input);
};
const image = (name: string) => new File([new Uint8Array(16)], name, { type: "image/png" });
const uploaded = (status: "allowed" | "blocked" | "pending", assetId = "asset_new") =>
  mock(async () => ({ assetId, status, asset: null, deliveryUrl: null }) as never);

describe("editorPhotoStatus", () => {
  it("accepts only photos everyone can see, and keeps undecided ones as being checked", () => {
    expect(editorPhotoStatus("allowed")).toBe("accepted");
    expect(editorPhotoStatus("limited")).toBe("accepted");
    expect(editorPhotoStatus("age-restricted")).toBe("refused");
    expect(editorPhotoStatus("blocked")).toBe("refused");
    expect(editorPhotoStatus("pending")).toBe("checking");
    expect(editorPhotoStatus(null)).toBe("checking");
  });
});

describe("createPhotoEditor", () => {
  it("moves a photo with its buttons, keeps the focus on it and says where it went", async () => {
    const onReorder = mock(async () => {});
    const { root, screen } = mountEditor({
      photos: [photo("a"), photo("b"), photo("c")],
      onReorder,
    });
    const later = screen.getByRole("button", { name: "later:1" });
    later.focus();
    fireEvent.click(later);
    expect(order(root)).toEqual(["b", "a", "c"]);
    expect(onReorder).toHaveBeenCalledWith(["b", "a", "c"]);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "later:2" }));
    expect(screen.getByRole("status").textContent).toBe("moved:2/3");
  });

  it("puts the old order back when the new one can't be saved", async () => {
    const { root, screen } = mountEditor({
      photos: [photo("a"), photo("b")],
      onReorder: () => Promise.reject(undefined),
    });
    fireEvent.click(screen.getByRole("button", { name: "later:1" }));
    expect((await screen.findByRole("alert")).textContent).toBe("msg:move-failed");
    expect(order(root)).toEqual(["a", "b"]);
  });

  it("moves a dragged photo to where it's dropped", () => {
    const onReorder = mock(async () => {});
    const { root, screen } = mountEditor({
      photos: [photo("a"), photo("b"), photo("c")],
      onReorder,
    });
    const slot = (alt: string) => screen.getByRole("img", { name: alt }).closest("li") as Element;
    fireEvent.dragStart(slot("c"));
    fireEvent.drop(slot("a"));
    expect(order(root)).toEqual(["c", "a", "b"]);
  });

  it("moves the focus to the next photo once one is removed", async () => {
    const options = { photos: [photo("a"), photo("b")] };
    const { editor, screen } = mountEditor({
      ...options,
      onRemove: async () => {
        editor.update({ ...editorOptions, photos: [photo("b")] });
      },
    });
    const editorOptions: PhotoEditorOptions = { messages: TEXT, photos: [], onRemove: () => {} };
    const button = screen.getByRole("button", { name: "remove:1" });
    button.focus();
    fireEvent.click(button);
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "remove:1" })),
    );
    expect(screen.queryByRole("img", { name: "a" })).toBeNull();
  });

  it("gives you an accepted upload to save, then shows it once", async () => {
    const onAdd = mock(async () => {});
    const options: PhotoEditorOptions = {
      messages: TEXT,
      photos: [photo("a")],
      upload: uploaded("allowed"),
      onAdd,
    };
    const { root, editor, screen } = mountEditor(options);
    pick(root, [image("new.png")]);
    await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(1));
    expect((onAdd.mock.calls as unknown as [{ assetId: string }][])[0]?.[0].assetId).toBe(
      "asset_new",
    );
    editor.update({ ...options, photos: [photo("a"), photo("asset_new")] });
    expect(
      screen.getAllByRole("listitem").filter((item) => item.querySelector("img")),
    ).toHaveLength(2);
  });

  it("never gives you a refused upload to save", async () => {
    const onAdd = mock(async () => {});
    const upload = uploaded("blocked");
    const { root } = mountEditor({ photos: [], upload, onAdd });
    pick(root, [image("bad.png")]);
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(root.querySelector('[data-cl-status="refused"]')).toBeInstanceOf(HTMLElement),
    );
    expect(onAdd).not.toHaveBeenCalled();
  });

  it("offers to add a photo only while there's room", () => {
    const { editor, screen } = mountEditor({ photos: [photo("a")], maxPhotos: 2 });
    screen.getByRole("button", { name: "msg:add" });
    editor.update({ messages: TEXT, photos: [photo("a"), photo("b")], maxPhotos: 2 });
    expect(screen.queryByRole("button", { name: "msg:add" })).toBeNull();
  });
});

for (const { name, mount } of WIDGET_BINDINGS) {
  it(`${name}: shows the saved photos and reports a new order`, async () => {
    const onReorder = mock(async () => {});
    const options = { photos: [photo("a"), photo("b")], onReorder, messages: TEXT };
    const editor = await mount("CalmLensPhotoEditor", options);
    cleanups.push(editor.unmount);
    fireEvent.click(within(editor.container).getByRole("button", { name: "earlier:2" }));
    expect(onReorder).toHaveBeenCalledWith(["b", "a"]);
    await editor.update({ ...options, photos: [photo("b"), photo("a"), photo("c")] });
    await waitFor(() => expect(order(editor.container)).toEqual(["b", "a", "c"]));
  });
}
