// `CalmLensAsset` shows an image as `CalmLensImage` does: at once on the page that uploaded it, and
// through its moderation, in every binding.
import { afterEach, describe, expect, it, mock, onTestFinished } from "bun:test";
import { fireEvent, waitFor } from "@testing-library/dom";
import { BINDINGS, type Mounted } from "./bindings";
import { uploadImage } from "./uploaded-image";

const THUMBHASH = "1QcSHQRnh493V4dIh4eXh1h4kJUI";
const SIGNED = "https://cdn.calmlens.com/v1/assets/proj_1/sig_grant";
const messages = { unavailable: "msg:unavailable" };

let mounted: Mounted | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});
const image = () =>
  mounted!.container.querySelector<HTMLImageElement>('img[data-cl-part="asset-content"]');
const root = () => mounted!.container.querySelector<HTMLElement>('[data-cl-widget="asset"]')!;

const answerInfo = (first: object | 403) => {
  const answer = { current: first };
  const original = globalThis.fetch;
  globalThis.fetch = (async () =>
    answer.current === 403
      ? Response.json({ code: "asset/not-available" }, { status: 403 })
      : Response.json(answer.current)) as unknown as typeof fetch;
  onTestFinished(() => {
    globalThis.fetch = original;
  });
  return answer;
};
const info = (id: string, more: object = {}) => ({
  id,
  projectId: "proj_1",
  type: "image",
  name: "cat.png",
  altText: "A cat",
  availability: "available" as const,
  content: {
    rendered: { kind: "image" as const, width: 640, height: 480 },
    preview: { width: 640, height: 480, thumbhash: THUMBHASH },
  },
  ...more,
});
const pending = (id: string) =>
  info(id, {
    availability: "unavailable",
    moderationPending: true,
    content: { width: 640, height: 480, rendered: null, preview: { thumbhash: THUMBHASH } },
  });

/** An image this page has uploaded: its asset's ID and URL. */
const uploaded = async () => {
  const { url, upload } = await uploadImage(640, 480);
  upload();
  await new Promise((resolve) => setTimeout(resolve, 30));
  return { url, id: url.slice(url.lastIndexOf("/") + 1) };
};

describe.each(BINDINGS)("CalmLensAsset's image ($name)", (binding) => {
  it("shows the file it was uploaded from at once, then the asset, without starting over", async () => {
    const { url, id } = await uploaded();
    const answer = answerInfo(pending(id));
    const onLoad = mock();
    const onAvailabilityChange = mock();
    mounted = binding.mountAsset({ src: url, messages, onLoad, onAvailabilityChange });
    await waitFor(() => expect(image()?.getAttribute("src")).toStartWith("blob:"));
    const shown = image()!;
    expect(shown.hasAttribute("data-cl-stand-in")).toBe(true);
    fireEvent.load(shown);
    expect(onLoad).not.toHaveBeenCalled();
    expect(onAvailabilityChange).not.toHaveBeenCalled();

    answer.current = info(id);
    await waitFor(() => expect(shown.getAttribute("src")).toStartWith(`${url}/rendered`), {
      timeout: 4000,
    });
    fireEvent.load(shown);
    await waitFor(() => expect(root().dataset.clState).toBe("loaded"));
    await waitFor(() => expect(shown.getAttribute("alt")).toBe("A cat"));
    expect(image()).toBe(shown);
    expect(root().dataset.clState).toBe("loaded");
    expect(onLoad).toHaveBeenCalledTimes(1);
    expect(onAvailabilityChange.mock.calls).toEqual([["available"]]);
  }, 10_000);

  it("finds the file by the info's ID when the URL is signed", async () => {
    const { id } = await uploaded();
    answerInfo(pending(id));
    mounted = binding.mountAsset({ src: SIGNED, info: info(id), messages });
    await waitFor(() => expect(image()?.getAttribute("src")).toStartWith("blob:"));
  });

  it("waits for an image that is being moderated, then shows it", async () => {
    const answer = answerInfo(pending("ast_moderated"));
    mounted = binding.mountAsset({ src: SIGNED, messages });
    await waitFor(() => expect(image()).not.toBeNull());
    const shown = image()!;
    const src = shown.getAttribute("src")!;
    fireEvent.error(shown);
    await waitFor(() => expect(shown.getAttribute("src")).toStartWith("data:image/gif"));
    expect(mounted.container.textContent).not.toContain("msg:unavailable");

    answer.current = info("ast_moderated");
    await waitFor(() => expect(shown.getAttribute("src")).toBe(src), { timeout: 4000 });
    fireEvent.load(shown);
    await waitFor(() => expect(root().dataset.clState).toBe("loaded"));
    expect(image()).toBe(shown);
  }, 10_000);

  it("shows the notice once CalmLens refuses it", async () => {
    const { url } = await uploaded();
    answerInfo(403);
    const onAvailabilityChange = mock();
    mounted = binding.mountAsset({ src: url, messages, onAvailabilityChange });
    await waitFor(() => expect(image()?.getAttribute("src")).toStartWith(`${url}/rendered`));
    fireEvent.error(image()!);
    await waitFor(() => expect(mounted!.container.textContent).toContain("msg:unavailable"));
    await waitFor(() => expect(onAvailabilityChange.mock.calls).toEqual([["unavailable"]]));
  }, 10_000);
});
