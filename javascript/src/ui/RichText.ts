// Safe Markdown, autolinking, and @mention lit-html renderer for Comments and Reviews.
// Never uses innerHTML or unsafeHTML; all link/mention URLs are strictly protocol-validated.

import { html, type TemplateResult } from "lit-html";
import {
  isSafeLinkUrl,
  type MentionCandidate,
  type MentionOptions,
  parseRichText,
  type RichTextBlock,
  type RichTextInline,
} from "./RichTextParse";

export type { MentionCandidate, MentionOptions, RichTextBlock, RichTextInline };
export { isSafeLinkUrl, parseRichText };

const renderInline = (
  node: RichTextInline,
  mentions: MentionOptions | undefined,
): TemplateResult | string => {
  switch (node.type) {
    case "text":
      return node.value;
    case "break":
      return html`<br />`;
    case "code":
      return html`<code data-cl-part="rich-inline-code">${node.value}</code>`;
    case "bold":
      return html`<strong>${node.children.map((child) => renderInline(child, mentions))}</strong>`;
    case "italic":
      return html`<em>${node.children.map((child) => renderInline(child, mentions))}</em>`;
    case "strike":
      return html`<del>${node.children.map((child) => renderInline(child, mentions))}</del>`;
    case "link":
      return html`<a
        data-cl-part="rich-link"
        href=${node.href}
        target="_blank"
        rel="noopener noreferrer ugc"
      >${node.label}</a>`;
    case "mention": {
      const url = mentions?.getUrl ? isSafeLinkUrl(mentions.getUrl(node.handle) ?? "") : undefined;
      if (url) {
        return html`<a
          data-cl-part="mention"
          data-cl-mention=${node.handle}
          href=${url}
          @click=${() => mentions?.onClick?.(node.handle)}
        >@${node.handle}</a>`;
      }
      if (mentions?.onClick) {
        return html`<button
          type="button"
          data-cl-part="mention"
          data-cl-mention=${node.handle}
          @click=${() => mentions.onClick?.(node.handle)}
        >@${node.handle}</button>`;
      }
      return html`<span data-cl-part="mention" data-cl-mention=${node.handle}>@${node.handle}</span>`;
    }
  }
};

const renderBlock = (
  block: RichTextBlock,
  mentions: MentionOptions | undefined,
): TemplateResult => {
  switch (block.type) {
    case "code":
      return html`<pre data-cl-part="rich-code"><code data-language=${block.language ?? ""}>${block.value}</code></pre>`;
    case "blockquote":
      return html`<blockquote data-cl-part="rich-quote">${block.blocks.map((child) => renderBlock(child, mentions))}</blockquote>`;
    case "paragraph":
      return html`<p>${block.children.map((child) => renderInline(child, mentions))}</p>`;
  }
};

/** Renders comment or review text safely with optional Markdown, autolinking, and `@mentions`. */
export const renderRichText = (
  source: string,
  options: { markdown?: boolean; mentions?: MentionOptions; part?: string } = {},
): TemplateResult => {
  const blocks = parseRichText(source, {
    markdown: options.markdown !== false,
    mentions: Boolean(options.mentions),
  });
  const part = options.part ?? "rich-body";
  const single = blocks.length === 1 ? blocks[0] : undefined;
  if (single?.type === "paragraph") {
    return html`<p data-cl-part=${part} dir="auto">${single.children.map((child) => renderInline(child, options.mentions))}</p>`;
  }
  return html`<div
    data-cl-part=${part}
    dir="auto"
  >${blocks.map((block) => renderBlock(block, options.mentions))}</div>`;
};
