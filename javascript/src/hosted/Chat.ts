import {
  CHAT_OPTION_NAMES,
  type ChatOptions,
  type ChatWidget,
  createChat,
  renderChatPreview,
} from "../ui/chat";
import { type HostedWidget, hostWidget } from "./Hosted";

export type { ChatOptions };
export type ChatHandle = Pick<ChatWidget, "focus" | "scrollToEnd">;

export const hostedChat: HostedWidget<ChatOptions, ChatHandle> = /* @__PURE__ */ hostWidget({
  name: "chat",
  optionNames: CHAT_OPTION_NAMES,
  methods: ["focus", "scrollToEnd"],
  preview: renderChatPreview,
  create: createChat,
});
