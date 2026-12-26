import { afterEach, describe, expect, it, mock } from "bun:test";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { createElement, createRef } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { flushSync as flushSvelte, mount as mountSvelte, unmount as unmountSvelte } from "svelte";
import { createApp, defineComponent, h, nextTick, ref } from "vue";
import "../src/elements";
import type { CalmLensCommentsElement } from "../src/comments/Elements";
import { CalmLensCommentsPreview } from "../src/comments/Preview";
import type { CalmLensComposerElement } from "../src/composer/Elements";
import type { CalmLensUploaderElement } from "../src/elements";
import type { CalmLensMediaPickerElement } from "../src/picker/Elements";
import * as react from "../src/react";
import * as svelte from "../src/svelte/index.js";
import { type CommentsInitialPage, parseSpreadsheetText } from "../src/ui";
import { floatHumanCheckFrame } from "../src/ui/BrowserHumanCheck";
import { isSafeHttpUrl, isSafeMediaUrl, isSafePreviewUri } from "../src/ui/SafeUrl";
import { DEFAULT_MAX_TEXT_BYTES } from "../src/ui/viewers/ViewerUrls";
import * as vue from "../src/vue";

let cleanups: (() => void)[] = [];
const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const cleanup of cleanups) cleanup();
  cleanups = [];
});

const mountRoot = () => {
  const host = document.body.appendChild(document.createElement("div"));
  cleanups.push(() => host.remove());
  return host;
};

describe("SafeUrl", () => {
  it("blocks dangerous schemes while permitting safe HTTP, media, and preview URIs", () => {
    expect(isSafeHttpUrl("https://example.com/a")).toBe(true);
    expect(isSafeHttpUrl("http://example.com/a")).toBe(true);
    expect(isSafeHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeHttpUrl("data:text/html,<script>alert(1)</script>")).toBe(false);
    expect(isSafeHttpUrl("//evil.example/path")).toBe(false);

    expect(isSafeMediaUrl("https://cdn.example/photo.png")).toBe(true);
    expect(isSafeMediaUrl("/relative/photo.png")).toBe(true);
    expect(isSafeMediaUrl("blob:https://example.com/123")).toBe(true);
    expect(isSafeMediaUrl("data:image/png;base64,AA==")).toBe(true);
    expect(isSafeMediaUrl("data:image/svg+xml,<svg/>")).toBe(false);
    expect(isSafeMediaUrl("data:text/html,hi")).toBe(false);
    expect(isSafeMediaUrl("javascript:alert(1)")).toBe(false);

    expect(isSafePreviewUri("file:///var/mobile/photo.jpg")).toBe(true);
    expect(isSafePreviewUri("content://media/external/images/1")).toBe(true);
    expect(isSafePreviewUri("javascript:alert(1)")).toBe(false);
  });
});

describe("floatHumanCheckFrame", () => {
  it("presents a dialog that cancels on Escape and restores prior focus", () => {
    const trigger = document.body.appendChild(document.createElement("button"));
    trigger.textContent = "Trigger";
    trigger.focus();
    cleanups.push(() => trigger.remove());

    const anchor = document.body.appendChild(document.createElement("div"));
    cleanups.push(() => anchor.remove());

    const frame = document.createElement("iframe");
    const onCancel = mock(() => {});
    const handle = floatHumanCheckFrame(frame, {
      title: "Human verification",
      prompt: "Verify you are human",
      anchor: () => anchor,
      onCancel,
    });
    cleanups.push(() => handle.remove());

    handle.show();
    const dialog = within(document.body).getByRole("dialog", { name: "Human verification" });
    if ("showPopover" in HTMLElement.prototype) {
      expect(dialog.getAttribute("popover")).toBe("manual");
    }

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);

    handle.remove();
    expect(within(document.body).queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});

describe("Viewers robustness", () => {
  it("parses CSV spreadsheets with quoted commas and escaped quotes", () => {
    const csv = 'Name,Note\n"Alice, Bob","Said ""Hello"""\n';
    const sheets = parseSpreadsheetText(csv);
    expect(sheets).toHaveLength(1);
    expect(sheets[0]?.rows).toHaveLength(2);
    expect(sheets[0]?.rows[1]?.cells.map((cell) => cell.text)).toEqual([
      "Alice, Bob",
      'Said "Hello"',
    ]);
  });

  it("shows a truncation notice when fetched plaintext exceeds the byte limit", async () => {
    const host = mountRoot();
    const bigChunk = "a".repeat(DEFAULT_MAX_TEXT_BYTES + 1024);
    globalThis.fetch = mock(
      async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode(bigChunk));
              controller.close();
            },
          }),
          { status: 200, headers: { "content-type": "text/plain" } },
        ),
    ) as unknown as typeof fetch;

    const viewer = document.createElement("calmlens-text-viewer") as HTMLElement & {
      asset: unknown;
      messages: unknown;
    };
    viewer.setAttribute("src", "https://cdn.example/assets/proj_1/asset_txt");
    viewer.asset = {
      id: "asset_txt",
      projectId: "proj_1",
      type: "plaintext-document",
    };
    viewer.messages = { textTruncated: "msg:truncated", textLabel: "msg:text-label" };
    host.append(viewer);

    await waitFor(() => {
      const region = within(host).getByRole("region", { name: "msg:text-label" });
      expect(region.textContent).toContain("msg:truncated");
      expect(region.querySelector("pre")?.textContent?.length).toBeLessThanOrEqual(
        DEFAULT_MAX_TEXT_BYTES,
      );
    });
  });
});

describe("React ergonomics", () => {
  it("inherits shared CalmLensProvider defaults and exposes composer forwardRef handle", () => {
    const host = mountRoot();
    const root = createRoot(host);
    cleanups.push(() => root.unmount());

    const composerRef = createRef<react.CalmLensComposerHandle>();
    const onSubmit = mock(() => {});

    flushSync(() => {
      root.render(
        createElement(
          react.CalmLensProvider,
          { uploaderId: "upl_ctx", messages: { submitLabel: "Send" } },
          createElement(react.CalmLensComposer, {
            ref: composerRef,
            label: "Provider composer",
            submitLabel: "Send via provider",
            onSubmit,
          }),
        ),
      );
    });

    const input = within(host).getByRole("textbox", {
      name: "Provider composer",
    }) as HTMLTextAreaElement;
    composerRef.current?.focus();
    expect(document.activeElement).toBe(input);

    fireEvent.input(input, { target: { value: "Hello React" } });
    expect(composerRef.current?.value).toBe("Hello React");

    composerRef.current?.clear();
    expect(composerRef.current?.value).toBe("");
    expect(input.value).toBe("");
  });

  it("renders CalmLensCommentsPreview synchronously without client hooks", () => {
    const page: CommentsInitialPage = {
      thread: { postCount: 1 },
      posts: [
        {
          id: "c1",
          author: { name: "Ada" },
          status: "published",
          body: "Server preview body",
        },
      ],
    };
    const html = renderToString(
      createElement(CalmLensCommentsPreview, {
        page,
        unstyled: true,
        className: "ssr-comments",
      }),
    );
    const parsed = document.createElement("div");
    parsed.innerHTML = html;
    const widget = parsed.querySelector('[data-cl-widget="comments"]');
    expect(widget?.classList.contains("ssr-comments")).toBe(true);
    expect(widget?.textContent).toContain("Server preview body");
  });
});

describe("Vue 3 ergonomics", () => {
  it("supports v-model and imperative expose on CalmLensComposer plus attribute forwarding on CalmLensComments", async () => {
    const host = mountRoot();
    const model = ref("Initial draft");
    const composerRef = ref<{ focus: () => void; clear: () => void; value: string }>();
    const app = createApp(
      defineComponent({
        setup() {
          vue.provideCalmLens({ baseUrl: "https://api.example.test/v1" });
          return () =>
            h("div", [
              h(vue.CalmLensComposer, {
                ref: composerRef as never,
                label: "Vue composer",
                modelValue: model.value,
                "onUpdate:modelValue": (next: string) => {
                  model.value = next;
                },
                onSubmit: () => {},
              }),
              h(vue.CalmLensComments, {
                projectId: "proj_1",
                thread: "thr_1",
                live: false,
                class: "extra-comments",
                "data-testid": "vue-comments-root",
                initialPage: {
                  thread: { postCount: 0 },
                  posts: [],
                },
              }),
            ]);
        },
      }),
    );
    cleanups.push(() => app.unmount());
    app.mount(host);
    await nextTick();

    const textarea = within(host).getByRole("textbox", {
      name: "Vue composer",
    }) as HTMLTextAreaElement;
    expect(textarea.value).toBe("Initial draft");

    textarea.value = "Updated from DOM";
    fireEvent.input(textarea);
    expect(model.value).toBe("Updated from DOM");
    expect(composerRef.value?.value).toBe("Updated from DOM");

    composerRef.value?.focus();
    expect(document.activeElement).toBe(textarea);

    composerRef.value?.clear();
    expect(composerRef.value?.value).toBe("");

    const commentsRoot = host.querySelector('[data-testid="vue-comments-root"]');
    expect(commentsRoot?.getAttribute("data-cl-widget")).toBe("comments");
    expect(commentsRoot?.classList.contains("extra-comments")).toBe(true);
  });
});

describe("Svelte 5 ergonomics", () => {
  it("forwards class and style on CalmLensComposer without clobbering widget root attributes", () => {
    const host = mountRoot();
    let mountedInstance: Record<string, unknown> | undefined;
    flushSvelte(() => {
      mountedInstance = mountSvelte(svelte.CalmLensComposer, {
        target: host,
        props: {
          label: "Svelte composer",
          value: "Hello Svelte",
          class: "custom-svelte-composer",
          style: "margin-top: 8px",
          onSubmit: () => {},
        },
      });
    });
    cleanups.push(() => {
      if (mountedInstance) unmountSvelte(mountedInstance);
    });

    const widget = host.querySelector('[data-cl-widget="composer"]');
    expect(widget?.classList.contains("custom-svelte-composer")).toBe(true);
    const textarea = within(host).getByRole("textbox", {
      name: "Svelte composer",
    }) as HTMLTextAreaElement;
    expect(textarea.value).toBe("Hello Svelte");
  });
});

describe("Custom Elements ergonomics and FACE", () => {
  it("reflects properties, bubbles/composes events across Shadow DOM, handles FACE callbacks, and guards malformed JSON", () => {
    const host = mountRoot();

    // Reflected properties
    const uploader = document.createElement("calmlens-uploader") as CalmLensUploaderElement;
    uploader.multiple = true;
    uploader.uploaderId = "upl_1";
    expect(uploader.hasAttribute("multiple")).toBe(true);
    expect(uploader.getAttribute("uploader-id")).toBe("upl_1");
    host.append(uploader);

    // Events bubble & compose across Shadow DOM boundaries
    const shadowHost = document.createElement("div");
    const shadow = shadowHost.attachShadow({ mode: "open" });
    const composer = document.createElement("calmlens-composer") as CalmLensComposerElement;
    composer.cancelable = true;
    composer.label = "Shadow composer";
    shadow.append(composer);
    host.append(shadowHost);

    const cancelReceived = mock(() => {});
    host.addEventListener("calmlens-cancel", cancelReceived);
    const cancelButton = within(shadow as unknown as HTMLElement).getByRole("button", {
      name: "Cancel",
    });
    fireEvent.click(cancelButton);
    expect(cancelReceived).toHaveBeenCalledTimes(1);

    // Form-Associated Custom Elements support
    const ComposerCtor = customElements.get("calmlens-composer") as unknown as {
      formAssociated?: boolean;
    };
    const UploaderCtor = customElements.get("calmlens-uploader") as unknown as {
      formAssociated?: boolean;
    };
    const PickerCtor = customElements.get("calmlens-media-picker") as unknown as {
      formAssociated?: boolean;
    };
    expect(ComposerCtor.formAssociated).toBe(true);
    expect(UploaderCtor.formAssociated).toBe(true);
    expect(PickerCtor.formAssociated).toBe(true);

    const textarea = shadow.querySelector("textarea") as HTMLTextAreaElement;
    textarea.value = "Will reset";
    fireEvent.input(textarea);
    (composer as unknown as { formDisabledCallback(disabled: boolean): void }).formDisabledCallback(
      true,
    );
    expect(textarea.disabled).toBe(true);
    (composer as unknown as { formDisabledCallback(disabled: boolean): void }).formDisabledCallback(
      false,
    );
    expect(textarea.disabled).toBe(false);
    (composer as unknown as { formResetCallback(): void }).formResetCallback();
    expect(textarea.value).toBe("");

    // Also verify picker and comments constructors exist and malformed viewer JSON does not throw
    const picker = document.createElement("calmlens-media-picker") as CalmLensMediaPickerElement;
    expect(picker.tagName.toLowerCase()).toBe("calmlens-media-picker");
    const comments = document.createElement("calmlens-comments") as CalmLensCommentsElement;
    comments.live = false;
    expect(comments.hasAttribute("live")).toBe(false);

    const sheetViewer = document.createElement("calmlens-spreadsheet-viewer");
    expect(() => {
      sheetViewer.setAttribute("asset", "{not valid json");
      host.append(sheetViewer);
    }).not.toThrow();
  });
});
