import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { signClientTokenWithApiKey } from "../src/client/CalmLensClientTokens";
import type { SignClientTokenOptions } from "../src/client/CalmLensTypes";
import { createMediaPicker, type MediaPicker, type PickedAsset } from "../src/ui";
import { MEDIA_BINDINGS, type Mounted } from "./media-bindings";

const PROJECT = "proj_7Hq2Lm4Np8Rs";
const UPLOADER = "upl_7Hq2Lm4Np8Rs";
const API_KEY = "ck_live_picker_tests_0123456789abcdef";

const messages = {
  pickerSelect: "msg:select",
  pickerAdd: "msg:add",
  pickerCrop: "msg:crop",
  pickerCropped: "msg:cropped",
  pickerEdit: "msg:edit",
  pickerFileName: "msg:name",
  pickerAltText: "msg:alt",
  pickerSave: "msg:save",
  pickerDelete: "msg:delete",
  pickerCancel: "msg:cancel",
  pickerDeleteTitle: "msg:delete {name}",
  pickerChangeFailed: "msg:change-failed",
  pickerUploadNotListed: "msg:not-listed",
  checking: "msg:checking",
  unavailable: "msg:unavailable",
  cropArea: "msg:area",
  cropConfirm: "msg:done",
  cropCancel: "msg:crop-cancel",
  cropFailed: "msg:crop-failed",
};

const asset = (id: string, extra: Partial<PickedAsset> = {}): PickedAsset => ({
  id,
  name: `${id}.jpg`,
  mimeType: "image/jpeg",
  kind: "image",
  size: 1000,
  width: 400,
  height: 300,
  folderId: null,
  createdAt: 1_764_547_200_000,
  visibility: "public",
  url: `https://cdn.calmlens.com/v1/assets/proj_1/${id}/rendered`,
  previewUrl: `https://cdn.calmlens.com/v1/assets/proj_1/${id}/preview`,
  altText: "",
  ...extra,
});

const sign = async (
  options: Omit<SignClientTokenOptions, "read"> & Pick<SignClientTokenOptions, "read">,
) => (await signClientTokenWithApiKey(API_KEY, { projectId: PROJECT, ...options })).token;

/** An API that keeps its files, and changes them as asked. */
const fakeApi = (start: PickedAsset[]) => {
  const files = new Map(start.map((file) => [file.id, file]));
  const requests: { method: string; url: URL; body?: unknown }[] = [];
  let refusal: { code: string; status: number } | undefined;
  const fetch = mock(async (address: string, init: RequestInit = {}) => {
    const url = new URL(address);
    const method = init.method ?? "GET";
    const body = typeof init.body === "string" ? JSON.parse(init.body) : undefined;
    requests.push({ method, url, body });
    if (method !== "GET" && refusal)
      return Response.json({ code: refusal.code, message: "no" }, { status: refusal.status });
    const id = url.pathname.split("/").at(-1)!;
    if (method === "PATCH") {
      files.set(id, { ...files.get(id)!, ...body });
      return Response.json(files.get(id));
    }
    if (method === "DELETE") {
      files.delete(id);
      return Response.json({ id, trashed: true });
    }
    if (url.pathname.endsWith("/folders")) return Response.json({ items: [] });
    const all = url.searchParams.get("includeUnavailable") === "true";
    const wanted = url.searchParams.get("filter");
    return Response.json({
      items: [...files.values()].filter(
        (file) =>
          (all || !file.status || file.status === "available") &&
          (!wanted || wanted.includes(`"${file.id}"`)),
      ),
      nextCursor: null,
    });
  });
  return {
    fetch,
    files,
    requests,
    writes: () => requests.filter(({ method }) => method !== "GET"),
    refuse: (next?: typeof refusal) => {
      refusal = next;
    },
  };
};

let mounted: Mounted | undefined;
let picker: MediaPicker | undefined;
const cleanups: (() => void)[] = [];
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  picker?.destroy();
  picker = undefined;
  for (const cleanup of cleanups.splice(0)) cleanup();
  document.body.replaceChildren();
});

/** Images load at a size, which the test's browser can't do. */
const loadImages = (width: number, height: number) => {
  const image = HTMLImageElement.prototype;
  const decode = spyOn(image, "decode").mockResolvedValue(undefined);
  cleanups.push(() => decode.mockRestore());
  for (const [name, value] of Object.entries({ naturalWidth: width, naturalHeight: height })) {
    const own = Object.getOwnPropertyDescriptor(image, name)!;
    Object.defineProperty(image, name, { configurable: true, get: () => value });
    cleanups.push(() => Object.defineProperty(image, name, own));
  }
};

describe.each(MEDIA_BINDINGS)("CalmLensMediaPicker, beyond choosing ($name)", ({ mount }) => {
  const view = () => within(mounted!.container);
  const button = (name: string) => view().getByRole("button", { name }) as HTMLButtonElement;
  const choose = async (name: string) =>
    fireEvent.click(await view().findByRole("option", { name: new RegExp(name) }));

  it("offers only what the client token allows", async () => {
    const api = fakeApi([asset("ast_a")]);
    const props = { projectId: PROJECT, messages, fetch: api.fetch };
    mounted = mount("picker", { ...props, token: await sign({ read: true }) });
    await choose("ast_a");
    for (const name of [messages.pickerAdd, messages.pickerEdit, messages.pickerDelete])
      expect(view().queryByRole("button", { name })).toBeNull();
    expect(api.requests.some(({ url }) => url.searchParams.has("includeUnavailable"))).toBe(false);
    mounted.unmount();

    mounted = mount("picker", {
      ...props,
      token: await sign({
        read: true,
        upload: { uploaderId: UPLOADER, singleUse: false },
        update: true,
        delete: true,
      }),
    });
    await choose("ast_a");
    for (const name of [messages.pickerAdd, messages.pickerEdit, messages.pickerDelete])
      button(name);
  });

  it("lists several sources, each with its own token, and the page's own files", async () => {
    const api = fakeApi([asset("ast_a")]);
    mounted = mount("picker", {
      messages,
      projectId: PROJECT,
      fetch: api.fetch,
      sources: [
        { id: "page", label: "On the page", items: [asset("ast_hero")] },
        {
          id: "yours",
          label: "Yours",
          token: await sign({ read: true, upload: { uploaderId: UPLOADER, singleUse: false } }),
        },
      ],
    });
    await choose("ast_hero");
    await choose("ast_a");
    expect(
      view()
        .getAllByRole("listbox")
        .map((grid) => grid.getAttribute("aria-label")),
    ).toEqual(["On the page", "Yours"]);
    expect(view().getAllByRole("option", { selected: true })).toHaveLength(1);
    expect(view().getAllByRole("button", { name: messages.pickerAdd })).toHaveLength(1);
  });

  it("renames and describes a file, keeping what was typed when it fails", async () => {
    const api = fakeApi([asset("ast_a")]);
    mounted = mount("picker", {
      projectId: PROJECT,
      messages,
      fetch: api.fetch,
      token: await sign({ read: true, update: true }),
    });
    await choose("ast_a");
    fireEvent.click(button(messages.pickerEdit));
    const name = view().getByRole("textbox", { name: messages.pickerFileName });
    expect(document.activeElement).toBe(name);
    fireEvent.input(name, { target: { value: "Shop front.jpg" } });
    fireEvent.input(view().getByRole("textbox", { name: messages.pickerAltText }), {
      target: { value: "The shop front" },
    });
    api.refuse({ code: "asset/update-failed", status: 500 });
    fireEvent.click(button(messages.pickerSave));
    expect((await view().findByRole("alert")).textContent).toBe(messages.pickerChangeFailed);
    expect(
      (view().getByRole("textbox", { name: messages.pickerFileName }) as HTMLInputElement).value,
    ).toBe("Shop front.jpg");
    api.refuse();
    fireEvent.click(button(messages.pickerSave));
    await view().findByRole("option", { name: "Shop front.jpg" });
    expect(api.writes().at(-1)).toMatchObject({
      method: "PATCH",
      body: { name: "Shop front.jpg", altText: "The shop front" },
    });
    expect(api.writes().at(-1)!.url.pathname).toBe(`/v1/projects/${PROJECT}/assets/ast_a`);
  });

  it("deletes a file once it's confirmed", async () => {
    const api = fakeApi([asset("ast_a"), asset("ast_b")]);
    const onSelectionChange = mock((_assets: PickedAsset[]) => {});
    mounted = mount("picker", {
      projectId: PROJECT,
      messages,
      fetch: api.fetch,
      token: await sign({ read: true, delete: true }),
      onSelectionChange,
    });
    await choose("ast_a");
    fireEvent.click(button(messages.pickerDelete));
    const dialog = view().getByRole("alertdialog", { name: "msg:delete ast_a.jpg" });
    fireEvent.keyDown(dialog, { key: "Escape" });
    await view().findByRole("option", { name: "ast_a.jpg" });
    expect(api.writes()).toEqual([]);

    fireEvent.click(button(messages.pickerDelete));
    fireEvent.click(button(messages.pickerDelete));
    await view().findByRole("option", { name: "ast_b.jpg" });
    expect(view().queryByRole("option", { name: "ast_a.jpg" })).toBeNull();
    expect(api.writes()).toMatchObject([{ method: "DELETE" }]);
    expect(onSelectionChange.mock.calls.at(-1)![0]).toEqual([]);
  });

  it("shows files that aren't available, but doesn't let them be chosen", async () => {
    const api = fakeApi([
      asset("ast_checking", { status: "checking", previewUrl: null }),
      asset("ast_blocked", { status: "unavailable", previewUrl: null }),
    ]);
    const onSelect = mock((_assets: PickedAsset[]) => {});
    const onSelectionChange = mock((_assets: PickedAsset[]) => {});
    mounted = mount("picker", {
      projectId: PROJECT,
      messages,
      fetch: api.fetch,
      token: await sign({ read: { includeUnavailable: true } }),
      onSelect,
      onSelectionChange,
    });
    await view().findByRole("option", { name: /ast_checking.*msg:checking/ });
    const blocked = view().getByRole("option", { name: /ast_blocked.*msg:unavailable/ });
    fireEvent.dblClick(blocked);
    await waitFor(() => expect(blocked.getAttribute("aria-selected")).toBe("true"));
    expect(button(messages.pickerSelect).disabled).toBe(true);
    expect(onSelect).not.toHaveBeenCalled();
    expect(onSelectionChange.mock.calls.at(-1)![0]).toEqual([]);
  });

  it("returns a chosen image's crop, starting from the saved one", async () => {
    loadImages(400, 300);
    const api = fakeApi([asset("ast_a"), asset("ast_b")]);
    const onSelect = mock((_assets: PickedAsset[]) => {});
    const saved = { x: 100, y: 0, width: 200, height: 200, shape: "rectangle" as const };
    mounted = mount("picker", {
      projectId: PROJECT,
      messages,
      fetch: api.fetch,
      token: await sign({ read: true }),
      crop: { aspectRatio: 1 },
      defaultSelected: [{ id: "ast_b", crop: saved }],
      onSelect,
    });
    const chosen = await view().findByRole("option", { name: /ast_b.*msg:cropped/ });
    expect(chosen.getAttribute("aria-selected")).toBe("true");
    fireEvent.click(button(messages.pickerSelect));
    expect(onSelect.mock.calls.at(-1)![0]).toMatchObject([{ id: "ast_b", crop: saved }]);

    fireEvent.click(button(messages.pickerCrop));
    const area = await view().findByRole("group", { name: messages.cropArea });
    fireEvent.keyDown(area, { key: "ArrowLeft" });
    fireEvent.click(button(messages.cropConfirm));
    fireEvent.click(button(messages.pickerSelect));
    expect(onSelect.mock.calls.at(-1)![0]).toMatchObject([
      { id: "ast_b", crop: { ...saved, x: 92 } },
    ]);

    // Cancelling keeps the crop as it was.
    fireEvent.click(button(messages.pickerCrop));
    fireEvent.keyDown(await view().findByRole("group", { name: messages.cropArea }), {
      key: "ArrowLeft",
    });
    fireEvent.click(button(messages.cropCancel));
    fireEvent.click(button(messages.pickerSelect));
    expect(onSelect.mock.calls.at(-1)![0]).toMatchObject([{ crop: { x: 92 } }]);
  });
});

describe("createMediaPicker uploads", () => {
  const mountPicker = async (
    api: ReturnType<typeof fakeApi>,
    uploaded: () => PickedAsset | undefined,
    includeUnavailable = false,
  ) => {
    const root = document.body.appendChild(document.createElement("div"));
    const uploads: { uploader: string; authorization: string | null }[] = [];
    const token = await sign({
      read: { includeUnavailable },
      upload: { uploaderId: UPLOADER, singleUse: false },
    });
    picker = createMediaPicker(root, {
      projectId: PROJECT,
      messages,
      token,
      fetch: async (url, init) => {
        const path = new URL(url).pathname;
        if (path.endsWith("/theme")) return Response.json({ humanCheck: "off" });
        if (!path.includes("/uploaders/")) return api.fetch(url, init);
        if (init.method === "POST") {
          uploads.push({
            uploader: path.split("/")[3]!,
            authorization: new Headers(init.headers).get("authorization"),
          });
          const file = uploaded();
          if (file) api.files.set(file.id, file);
        }
        return Response.json({
          id: "ast_new",
          name: "new.jpg",
          uploaderId: UPLOADER,
          createdAt: 0,
          upload: { status: "completed", partsReceived: 1 },
          classification: { status: "completed", moderation: { decision: "allowed" } },
        });
      },
    });
    await within(root).findByRole("option", { name: "ast_a.jpg" });
    const input = root.querySelector<HTMLInputElement>('input[type="file"]')!;
    const file = new File(["photo"], "new.jpg", { type: "image/jpeg" });
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    fireEvent.change(input);
    return { view: within(root), uploads, token };
  };

  it("adds a file through the token's uploader, lists it and chooses it", async () => {
    const api = fakeApi([asset("ast_a")]);
    const { view, uploads, token } = await mountPicker(api, () => asset("ast_new"));
    const added = await view.findByRole("option", { name: "ast_new.jpg" });
    await waitFor(() => expect(added.getAttribute("aria-selected")).toBe("true"));
    expect(uploads).toEqual([{ uploader: UPLOADER, authorization: `Bearer ${token}` }]);
    expect(picker!.selected.map(({ id }) => id)).toEqual(["ast_new"]);
  });

  it("says when an upload can't be listed", async () => {
    const api = fakeApi([asset("ast_a")]);
    const { view } = await mountPicker(api, () => undefined);
    await view.findByText(messages.pickerUploadNotListed);
    expect(picker!.selected).toEqual([]);
  });

  it("chooses an upload that was still being checked once it's available", async () => {
    const api = fakeApi([asset("ast_a")]);
    const { view } = await mountPicker(
      api,
      () => asset("ast_new", { status: "checking", previewUrl: null }),
      true,
    );
    await view.findByRole("option", { name: /ast_new.*msg:checking/ });
    expect(picker!.selected).toEqual([]);
    api.files.set("ast_new", asset("ast_new", { status: "available" }));
    await waitFor(() => expect(picker!.selected.map(({ id }) => id)).toEqual(["ast_new"]), {
      timeout: 6000,
    });
  }, 10_000);
});

it("keeps a source's files, and what was chosen from it, when another goes", async () => {
  const api = fakeApi([asset("ast_a")]);
  const token = await sign({ read: true });
  const container = document.body.appendChild(document.createElement("div"));
  const onSelectionChange = mock();
  const yours = { id: "yours", token };
  const page = (...ids: string[]) => ({ id: "page", items: ids.map((id) => asset(id)) });
  const options = { projectId: PROJECT, multiple: true, fetch: api.fetch, onSelectionChange };
  picker = createMediaPicker(container, { ...options, sources: [page("ast_x", "ast_y"), yours] });
  const chosen = () => picker!.selected.map(({ id }) => id);
  for (const name of [/ast_a/, /ast_x/, /ast_y/])
    fireEvent.click(await within(container).findByRole("option", { name }));
  const listed = api.requests.length;

  picker.update({ ...options, sources: [page("ast_y"), yours] });
  expect(chosen()).toEqual(["ast_a", "ast_y"]);
  picker.update({ ...options, sources: [yours] });
  expect(chosen()).toEqual(["ast_a"]);
  expect(onSelectionChange).toHaveBeenCalledTimes(5);
  expect(within(container).getAllByRole("option")).toHaveLength(1);
  expect(api.requests).toHaveLength(listed);
});
