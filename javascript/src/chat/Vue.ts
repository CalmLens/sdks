import { renderChatPreview } from "../ui/chat/Preview";
import {
  CHAT_OPTION_NAMES,
  type ChatOptions,
  type ChatWidget,
  createChat,
} from "../ui/chat/Widget";
import { createWidgetComponent } from "../ui/VueWidget";

/**
 * A conversation: its messages, and a box to write one. It shows what moderation did to each
 * message, and sends and receives through your own chat service.
 */
export const CalmLensChat = /* @__PURE__ */ createWidgetComponent<
  ChatOptions,
  ChatWidget,
  "focus" | "scrollToEnd"
>({
  name: "chat",
  displayName: "CalmLensChat",
  optionNames: CHAT_OPTION_NAMES,
  booleans: ["hasOlder", "disabled"],
  create: createChat,
  methods: ["focus", "scrollToEnd"],
  preview: renderChatPreview,
});
