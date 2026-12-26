import { type AttachableWidget, createElementWidget } from "../ui/Attach";
import { renderChatPreview } from "../ui/chat/Preview";
import {
  CHAT_OPTION_NAMES,
  type ChatOptions,
  type ChatWidget,
  createChat,
} from "../ui/chat/Widget";
import { createWidgetElement } from "../ui/ElementWidget";
import { serverRoot } from "../ui/ServerTheme";

/**
 * `<calmlens-chat>`. A conversation: its messages, and a box to write one. It shows what
 * moderation did to each message, and sends and receives through your own chat service. Set its
 * options as properties, or as attributes for text, numbers and switches.
 */
export const CalmLensChatElement = /* @__PURE__ */ createWidgetElement<
  ChatOptions,
  ChatWidget,
  "focus" | "scrollToEnd"
>({
  optionNames: CHAT_OPTION_NAMES,
  attributes: { label: "text", hasOlder: "boolean", disabled: "boolean" },
  required: ["items"],
  create: createChat,
  methods: ["focus", "scrollToEnd"],
});
export type CalmLensChatElement = InstanceType<typeof CalmLensChatElement>;

/** A conversation, for `attach`. */
export const chatWidget: AttachableWidget<ChatOptions, CalmLensChatElement> =
  /* @__PURE__ */ createElementWidget({
    name: "chat",
    element: CalmLensChatElement,
    optionNames: CHAT_OPTION_NAMES,
    preview: renderChatPreview,
    root: (options) => serverRoot("chat", options),
  });
