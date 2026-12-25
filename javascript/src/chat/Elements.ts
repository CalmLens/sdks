import {
  CHAT_OPTION_NAMES,
  type ChatOptions,
  type ChatWidget,
  createChat,
} from "../ui/chat/Widget";
import type { CustomElementAttributes } from "../ui/ElementUtils";
import { createWidgetElement } from "../ui/ElementWidget";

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

if (typeof customElements !== "undefined" && !customElements.get("calmlens-chat"))
  customElements.define("calmlens-chat", CalmLensChatElement);

declare global {
  interface HTMLElementTagNameMap {
    "calmlens-chat": CalmLensChatElement;
  }
  namespace JSX {
    interface IntrinsicElements {
      "calmlens-chat": CustomElementAttributes<Partial<ChatOptions>>;
    }
  }
}
