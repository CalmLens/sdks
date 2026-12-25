import { escapeHtml } from "../EscapeHtml";
import { mergeText } from "../WidgetText";
import { DEFAULT_CHAT_MESSAGES } from "./Messages";
import type { ChatOptions } from "./Widget";

/** The messages as they'll first be read, until the chat mounts. Covered ones stay covered. */
export const renderChatPreview = ({
  items,
  label,
  messages,
}: Pick<ChatOptions, "items" | "label" | "messages">): string => {
  const text = mergeText(DEFAULT_CHAT_MESSAGES, messages);
  const shown = items.filter((item) => item.mine || (item.status ?? "sent") === "sent");
  const list = shown
    .map((item) => {
      const name = item.mine ? text.you : (item.author?.name ?? text.them);
      const body = item.covered ? text.covered : (item.text ?? "");
      return `<li data-cl-part="chat-item"${item.mine ? " data-cl-mine" : ""} data-cl-status="${escapeHtml(item.status ?? "sent")}"><div data-cl-part="chat-content"><span data-cl-part="sr">${escapeHtml(name)}:</span><div data-cl-part="chat-bubble"${item.covered ? " data-cl-covered" : ""}><p dir="auto">${escapeHtml(body)}</p></div></div></li>`;
    })
    .join("");
  return `<div data-cl-part="chat-frame"><div data-cl-part="chat-log" role="log" aria-label="${escapeHtml(label ?? text.label)}"><div data-cl-part="chat-scroll">${
    list
      ? `<ol data-cl-part="chat-list">${list}</ol>`
      : `<p data-cl-part="chat-empty">${escapeHtml(text.empty)}</p>`
  }</div></div></div>`;
};
