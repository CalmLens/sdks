// What a server's HTML may hold, in every state the visual tests draw.
import { expect, it } from "bun:test";
import * as elements from "../src/elements";
import * as ui from "../src/ui";
import { formatDateTime } from "../src/ui/DateTime";
import { CASES, HOSTILE } from "./visual/cases";

const parse = (html: string) => {
  const template = document.createElement("template");
  template.innerHTML = html;
  return template.content;
};
const SECRET = "clt_private";
const secrets = {
  token: SECRET,
  tokenUrl: `https://example.com/${SECRET}`,
  getToken: async () => SECRET,
  onSubmit: () => SECRET,
};

for (const [widget, cases] of Object.entries(CASES)) {
  it(`escapes what ${widget} is given, and leaves out tokens and callbacks`, () => {
    for (const [name, { widget: token, options }] of Object.entries(cases)) {
      const html = ui.renderWidget(token, { ...options, ...secrets } as never);
      const page = parse(html);
      expect([name, page.children.length]).toEqual([name, 1]);
      expect(html).not.toContain(SECRET);
      expect(html).not.toMatch(/=>|function|\[object |undefined|\$\{/);
      expect(page.querySelector("script, iframe[srcdoc], [src=x]")).toBeNull();
      for (const element of page.querySelectorAll("*")) {
        for (const { name: attribute, value } of element.attributes) {
          expect(attribute).not.toMatch(/^on|[@?.<>"']/);
          expect(value).not.toMatch(/^\s*javascript:/i);
        }
      }
      // The hostile text itself still reads as it was written
      if (html.includes("onerror")) expect(html).not.toContain(HOSTILE);
    }
  });
}

it("leaves out links and media that aren't safe to open", () => {
  const url = "javascript:alert(1)";
  const html = [
    elements.renderPhotoEditorPreview({ photos: [{ id: "a", url }] }),
    elements.renderReviewQueuePreview({
      initialPage: {
        items: [{ id: "a", type: "image", url, authorUrl: url } as never],
        nextCursor: null,
      },
      load: async () => ({ items: [], nextCursor: null }),
      onDecide() {},
    } as never),
    ui.renderChatPreview({
      items: [{ id: "a", attachments: [{ type: "image", url }], sentAt: 0 }],
    } as never),
  ].join("");
  expect(html).not.toContain("javascript:");
});

it("shows the report dialog closed or open, as it's told", () => {
  const dialog = (options: object) =>
    parse(ui.renderWidget(ui.reportDialogWidget, options as never)).querySelector("dialog")!;
  expect(dialog({ onSubmit() {} }).hasAttribute("open")).toBe(false);
  expect(dialog({ onSubmit() {}, open: true }).hasAttribute("open")).toBe(true);
});

it("dates what a server renders in UTC and the page's language", () => {
  const time = Date.UTC(2025, 5, 2, 9, 5);
  const options = {
    items: [{ id: "1", text: "Hi", sentAt: time }],
  };
  expect(ui.renderWidget(ui.chatWidget, options as never)).toContain("9:05");
  expect(formatDateTime(new Date(time), "en-US", "UTC").replace(/\s/g, " ")).toBe(
    "Jun 2, 2025, 9:05 AM",
  );
  expect(formatDateTime(new Date(time), "vi", "UTC")).toMatch(/^09:05 /);
  expect(formatDateTime(new Date(time), "ko", "UTC")).not.toContain("..");
});

it("keeps the widget out of sight until it has loaded, whatever the stylesheet says", async () => {
  const { widget, options } = CASES.textViewerWidget!.loading!;
  const parent = document.body.appendChild(document.createElement("div"));
  parent.innerHTML = ui.renderWidget(widget, options as never);
  const { element, destroy } = ui.attach(parent.children[0]!, widget, options as never);
  expect(element.style.getPropertyValue("display")).toBe("none");
  expect(element.style.getPropertyPriority("display")).toBe("important");
  destroy();
  parent.remove();
});
