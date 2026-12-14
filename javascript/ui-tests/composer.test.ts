import { afterEach, describe, expect, it, mock } from "bun:test";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { flushSync as flushSvelte, mount as mountSvelte, unmount as unmountSvelte } from "svelte";
import { createApp, h } from "vue";
import "../src/elements";
import * as react from "../src/react";
import * as svelte from "../src/svelte/index.js";
import { MockCalmLensAppClient } from "../src/testing";
import {
  type ComposerOptions,
  type ComposerSubmission,
  type ComposerSubmittedResult,
  createComposer,
} from "../src/ui";
import * as vue from "../src/vue";

const PRESET_ID = "upl_4Lk8Qw2Xm9Rt5Vb3Nc7P";

const photo = (name = "photo.png", size = 16, type = "image/png") =>
  new File([new Uint8Array(size)], name, { type });

const pickFiles = (container: HTMLElement, files: File[]) => {
  const input = container.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error("Expected composer file input");
  Object.defineProperty(input, "files", { value: files, configurable: true });
  fireEvent.change(input);
};

let cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups) cleanup();
  cleanups = [];
});

const mountRoot = () => {
  const host = document.body.appendChild(document.createElement("div"));
  cleanups.push(() => host.remove());
  return host;
};

describe("createComposer", () => {
  it("validates empty submissions and clears inline errors on input", () => {
    const host = mountRoot();
    const onSubmit = mock(() => {});
    const widget = createComposer(host, {
      label: "Post",
      submitLabel: "Publish",
      messages: { empty: "msg:empty" },
      onSubmit,
    });
    cleanups.push(() => widget.destroy());

    const screen = within(host);
    fireEvent.click(screen.getByRole("button", { name: "Publish" }));

    expect(screen.getByRole("alert").textContent).toBe("msg:empty");
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Post" }));
    expect(onSubmit).not.toHaveBeenCalled();

    const textarea = screen.getByRole("textbox", { name: "Post" }) as HTMLTextAreaElement;
    textarea.value = "Hello";
    fireEvent.input(textarea);

    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("rejects invalid file types and oversized files in custom onSubmit mode", async () => {
    const host = mountRoot();
    const widget = createComposer(host, {
      label: "Post",
      accept: "image/png",
      maxFileSize: 10,
      messages: {
        fileNotAccepted: "msg:bad-type",
        fileTooLarge: "msg:too-large",
        attach: "msg:attach",
      },
      onSubmit: () => {},
    });
    cleanups.push(() => widget.destroy());

    const screen = within(host);
    pickFiles(host, [new File(["hi"], "note.txt", { type: "text/plain" })]);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("msg:bad-type"));

    pickFiles(host, [photo("huge.png", 32, "image/png")]);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("msg:too-large"));
    expect(widget.files).toEqual([]);
  });

  it("submits text and attachments via onSubmit, clears on success, and preserves state on failure", async () => {
    const host = mountRoot();
    let shouldFail = true;
    const submitted: ComposerSubmission[] = [];
    const results: ComposerSubmittedResult[] = [];
    const errors: unknown[] = [];

    const widget = createComposer(host, {
      label: "Post",
      submitLabel: "Publish",
      messages: {
        attach: "msg:attach",
        attachmentRemove: "msg:remove:{name}",
      },
      onSubmit: async (submission) => {
        if (shouldFail) throw new Error("server-rejected");
        submitted.push(submission);
      },
      onSubmitted: (result) => results.push(result),
      onError: (error) => errors.push(error),
    });
    cleanups.push(() => widget.destroy());

    const screen = within(host);
    const file = photo("first.png");
    const textarea = screen.getByRole("textbox", { name: "Post" }) as HTMLTextAreaElement;
    textarea.value = "Checking my post";
    fireEvent.input(textarea);
    pickFiles(host, [file]);

    await screen.findByRole("button", { name: "msg:remove:first.png" });

    // Failed submit keeps text + attachment and renders error.
    fireEvent.click(screen.getByRole("button", { name: "Publish" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("server-rejected"));
    expect(errors).toHaveLength(1);
    expect((screen.getByRole("textbox", { name: "Post" }) as HTMLTextAreaElement).value).toBe(
      "Checking my post",
    );
    expect(widget.files).toHaveLength(1);

    // Ctrl+Enter while composing does not submit.
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Post" }), {
      key: "Enter",
      ctrlKey: true,
      isComposing: true,
    });
    expect(submitted).toHaveLength(0);

    // Succeeding Ctrl+Enter submits and resets.
    shouldFail = false;
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Post" }), {
      key: "Enter",
      ctrlKey: true,
    });
    await waitFor(() => expect(results).toHaveLength(1));

    expect(submitted).toHaveLength(1);
    expect(submitted[0]?.text).toBe("Checking my post");
    expect(submitted[0]?.files).toEqual([file]);
    expect(results[0]?.text).toBe("Checking my post");
    expect((screen.getByRole("textbox", { name: "Post" }) as HTMLTextAreaElement).value).toBe("");
    expect(widget.files).toEqual([]);
  });

  it("uploads text and attachments directly when uploaderId is configured", async () => {
    const host = mountRoot();
    const results: ComposerSubmittedResult[] = [];
    const widget = createComposer(host, {
      label: "Post",
      submitLabel: "Upload post",
      uploaderId: PRESET_ID,
      token: `clct_${btoa(JSON.stringify({ v: 1, p: "project-1", k: "clsk_mock", e: Date.now() + 3_600_000, u: { u: PRESET_ID } })).replaceAll("=", "")}.${"a".repeat(64)}`,
      multiple: true,
      createUploadClient: (options) =>
        new MockCalmLensAppClient({
          ...options,
          mockOptions: { moderate: () => "allowed", uploader: { access: "token" } },
        }),
      onSubmitted: (result) => results.push(result),
    });
    cleanups.push(() => widget.destroy());

    const screen = within(host);
    const textarea = screen.getByRole("textbox", { name: "Post" }) as HTMLTextAreaElement;
    textarea.value = "Direct uploader post";
    fireEvent.input(textarea);
    pickFiles(host, [photo("one.png"), photo("two.png")]);

    await waitFor(() => expect(widget.files).toHaveLength(2));
    fireEvent.click(screen.getByRole("button", { name: "Upload post" }));

    await waitFor(() => expect(results).toHaveLength(1));
    expect(results[0]?.text).toBe("Direct uploader post");
    expect(typeof results[0]?.assetId).toBe("string");
    expect(results[0]?.status).toBe("allowed");
    expect(results[0]?.attachments).toHaveLength(2);
    expect(results[0]?.attachments.every((item) => typeof item.assetId === "string")).toBe(true);
  });

  it("allocates bundle upload tokens once on first attachment with startAttachments", async () => {
    const host = mountRoot();
    const startAttachments = mock(async () => ({
      bundleId: "bnd_test_1",
      uploaderId: PRESET_ID,
      tokens: [1, 2].map(
        () =>
          `clct_${btoa(JSON.stringify({ v: 1, p: "project-1", k: "clsk_mock", e: Date.now() + 3_600_000, u: { u: PRESET_ID } })).replaceAll("=", "")}.${"a".repeat(64)}`,
      ),
    }));
    const submitted: ComposerSubmission[] = [];

    const widget = createComposer(host, {
      label: "Post",
      submitLabel: "Publish",
      startAttachments,
      createUploadClient: (options) =>
        new MockCalmLensAppClient({
          ...options,
          mockOptions: { moderate: () => "allowed", uploader: { access: "token" } },
        }),
      onSubmit: async (submission) => {
        submitted.push(submission);
      },
    });
    cleanups.push(() => widget.destroy());

    const screen = within(host);
    pickFiles(host, [photo("a.png"), photo("b.png")]);
    await waitFor(() => expect(widget.files).toHaveLength(2));
    expect(startAttachments).toHaveBeenCalledTimes(1);

    const textarea = screen.getByRole("textbox", { name: "Post" }) as HTMLTextAreaElement;
    textarea.value = "With bundle";
    fireEvent.input(textarea);
    fireEvent.click(screen.getByRole("button", { name: "Publish" }));

    await waitFor(() => expect(submitted).toHaveLength(1));
    expect(submitted[0]?.bundleId).toBe("bnd_test_1");
    expect(submitted[0]?.attachments).toHaveLength(2);
    expect(submitted[0]?.attachments.every((item) => typeof item.assetId === "string")).toBe(true);
  });

  it("keeps form and textarea DOM nodes intact on non-visual updates while using the latest handlers", async () => {
    const host = mountRoot();
    const calls: string[] = [];
    const widget = createComposer(host, {
      label: "Post",
      submitLabel: "Publish",
      messages: { empty: "msg:empty" },
      onSubmit: async ({ text }) => {
        calls.push(`first:${text}`);
      },
    });
    cleanups.push(() => widget.destroy());

    const screen = within(host);
    const initialForm = host.querySelector("form");
    const initialTextarea = screen.getByRole("textbox", { name: "Post" }) as HTMLTextAreaElement;

    widget.update({
      label: "Post",
      submitLabel: "Publish",
      messages: { empty: "msg:empty" },
      onSubmit: async ({ text }) => {
        calls.push(`second:${text}`);
      },
    });

    expect(host.querySelector("form")).toBe(initialForm);
    expect(screen.getByRole("textbox", { name: "Post" })).toBe(initialTextarea);

    initialTextarea.value = "Updated callback";
    fireEvent.input(initialTextarea);
    fireEvent.click(screen.getByRole("button", { name: "Publish" }));

    await waitFor(() => expect(calls).toEqual(["second:Updated callback"]));
  });
});

describe("CalmLensComposer bindings", () => {
  const renderReact = (options: ComposerOptions): HTMLElement => {
    const host = mountRoot();
    const root = createRoot(host);
    flushSync(() => root.render(createElement(react.CalmLensComposer, options)));
    cleanups.push(() => root.unmount());
    return host;
  };

  const renderVue = (options: ComposerOptions): HTMLElement => {
    const host = mountRoot();
    const app = createApp({ render: () => h(vue.CalmLensComposer, options) });
    app.mount(host);
    cleanups.push(() => app.unmount());
    return host;
  };

  const renderSvelte = (options: ComposerOptions): HTMLElement => {
    const host = mountRoot();
    let mounted: Record<string, unknown> = {};
    flushSvelte(() => {
      mounted = mountSvelte(svelte.CalmLensComposer, { target: host, props: options });
    });
    cleanups.push(() => unmountSvelte(mounted));
    return host;
  };

  const renderElement = (options: ComposerOptions): HTMLElement => {
    const host = mountRoot();
    const el = document.createElement("calmlens-composer");
    if (options.label) el.setAttribute("label", options.label);
    if (options.submitLabel) el.setAttribute("submit-label", options.submitLabel);
    if (options.onSubmit) el.onSubmit = options.onSubmit;
    if (options.onSubmitted) {
      el.addEventListener("calmlens-submitted", (event) =>
        options.onSubmitted?.((event as CustomEvent<ComposerSubmittedResult>).detail),
      );
    }
    host.append(el);
    return host;
  };

  for (const [name, mount] of [
    ["React", renderReact],
    ["Vue", renderVue],
    ["Svelte", renderSvelte],
    ["Web Component", renderElement],
  ] as const) {
    it(`${name} mounts, submits via onSubmit, and emits submitted`, async () => {
      const received: ComposerSubmission[] = [];
      const done: ComposerSubmittedResult[] = [];
      const host = mount({
        label: "Your post",
        submitLabel: "Send",
        onSubmit: async (submission) => {
          received.push(submission);
        },
        onSubmitted: (result) => done.push(result),
      });

      const screen = within(host);
      const textarea = screen.getByRole("textbox", { name: "Your post" }) as HTMLTextAreaElement;
      textarea.value = `Hello from ${name}`;
      fireEvent.input(textarea);
      fireEvent.click(screen.getByRole("button", { name: "Send" }));

      await waitFor(() => expect(done).toHaveLength(1));
      expect(received[0]?.text).toBe(`Hello from ${name}`);
      expect(
        (screen.getByRole("textbox", { name: "Your post" }) as HTMLTextAreaElement).value,
      ).toBe("");
    });
  }

  it("renders and submits again after destroy and remount on the same element", async () => {
    const received: string[] = [];
    const host = mountRoot();
    const first = createComposer(host, {
      label: "Your post",
      submitLabel: "Post",
      onSubmit: async () => {},
    });
    expect(within(host).getByRole("button", { name: "Post" })).toBeInstanceOf(HTMLElement);
    first.destroy();
    expect(host.childElementCount).toBe(0);

    const second = createComposer(host, {
      label: "Your post",
      submitLabel: "Post",
      onSubmit: async (submission) => {
        received.push(submission.text);
      },
    });
    cleanups.push(() => second.destroy());

    const screen = within(host);
    const textarea = screen.getByRole("textbox", { name: "Your post" }) as HTMLTextAreaElement;
    textarea.value = "Remounted post";
    fireEvent.input(textarea);
    fireEvent.click(screen.getByRole("button", { name: "Post" }));

    await waitFor(() => expect(received).toEqual(["Remounted post"]));
  });
});
