"use client";

import { renderChatPreview } from "../ui/chat/Preview";
import {
  CHAT_OPTION_NAMES,
  type ChatOptions,
  type ChatWidget,
  createChat,
} from "../ui/chat/Widget";
import { chatSheets } from "../ui/ReactStyleSheets";
import { createWidgetComponent, type WidgetProps } from "../ui/ReactWidget";
import { chatPieces } from "./Pieces";

export type CalmLensChatHandle = Pick<ChatWidget, "focus" | "scrollToEnd">;
export type CalmLensChatProps = WidgetProps<ChatOptions>;

/** The chat with its own layout. */
const StyledChat = /* @__PURE__ */ createWidgetComponent<
  ChatOptions,
  ChatWidget,
  keyof CalmLensChatHandle
>({
  name: "chat",
  displayName: "CalmLensChat",
  optionNames: CHAT_OPTION_NAMES,
  create: createChat,
  methods: ["focus", "scrollToEnd"],
  sheets: chatSheets,
  preview: renderChatPreview,
});

/**
 * A conversation: its messages, and a box to write one. It shows what moderation did to each
 * message, and sends and receives through your own chat service.
 *
 * For a layout of your own, put its pieces inside `CalmLensChat.Root`.
 */
export const CalmLensChat = /* @__PURE__ */ Object.assign(StyledChat, chatPieces);

export { type ChatItemProps, type UseCalmLensChatResult, useCalmLensChat } from "./Pieces";
