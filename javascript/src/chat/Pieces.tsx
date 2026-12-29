"use client";

// The chat's pieces, for a layout of your own: `CalmLensChat.Root` and what goes in it.
import {
  CHAT_OPTION_NAMES,
  type ChatItem,
  type ChatOptions,
  type ChatWidget,
  type ChatWidgetState,
  createChat,
  chatPieces as preview,
} from "../ui/chat/Widget";
import { createWidgetPieces } from "../ui/ReactPieces";
import { chatSheets } from "../ui/ReactStyleSheets";

export interface ChatItemProps {
  /** The message it's for. Inside a list that draws each message itself, it's that one. */
  item?: ChatItem;
}

type ChatAction = "focus" | "scrollToEnd" | "reveal" | "react" | "retry" | "loadOlder";

export type UseCalmLensChatResult = ChatWidgetState & Pick<ChatWidget, ChatAction>;

const created = /* @__PURE__ */ (() => {
  const { Root, piece, list, useWidget } = createWidgetPieces<
    ChatOptions,
    ChatWidgetState,
    ChatWidget,
    ChatAction
  >({
    name: "chat",
    component: "CalmLensChat",
    optionNames: CHAT_OPTION_NAMES,
    create: createChat,
    preview,
    sheets: chatSheets,
    actions: ["focus", "scrollToEnd", "reveal", "react", "retry", "loadOlder"],
  });
  const ofItem = {
    own: ["item"] as const,
    keyOf: ({ item }: ChatItemProps) => {
      if (!item) throw new Error("[calmlens] CalmLensChat.Item needs an item, or a List around it");
      return item;
    },
  };
  return {
    useWidget,
    pieces: {
      /** Runs the chat. It takes every option `CalmLensChat` does, and your layout. */
      Root,
      /** What scrolls, starting from the newest message. */
      Log: piece("log", "Log", "div"),
      LoadOlder: piece("load-older", "LoadOlder", "button"),
      /** The messages. Its child can be a function that draws each one with `Item`. */
      List: list<"ol", ChatItem>("list", "List", "ol", {
        item: "item",
        items: ({ items }) => items,
        idOf: ({ id }) => id,
      }),
      /** The date, above the first message of a day. */
      Day: piece<"li", ChatItemProps>("day", "Day", "li", ofItem),
      Item: piece<"li", ChatItemProps>("item", "Item", "li", ofItem),
      Avatar: piece<"img", ChatItemProps>("avatar", "Avatar", "img", ofItem),
      Author: piece<"span", ChatItemProps>("author", "Author", "span", ofItem),
      /** The message itself, or its cover. */
      Bubble: piece<"div", ChatItemProps>("bubble", "Bubble", "div", ofItem),
      React: piece<"button", ChatItemProps>("react", "React", "button", ofItem),
      /** The emoji to choose from, once `React` is pressed. */
      ReactionChoices: piece<"div", ChatItemProps>(
        "reaction-choices",
        "ReactionChoices",
        "div",
        ofItem,
      ),
      Reactions: piece<"ul", ChatItemProps>("reactions", "Reactions", "ul", ofItem),
      Report: piece<"button", ChatItemProps>("report", "Report", "button", ofItem),
      Time: piece<"time", ChatItemProps>("time", "Time", "time", ofItem),
      /** Whether it was sent, held, refused or read, and the button to send it again. */
      Note: piece<"p", ChatItemProps>("note", "Note", "p", ofItem),
      Empty: piece("empty", "Empty", "div"),
      /** Goes to the newest message, once one arrives out of sight. */
      Jump: piece("jump", "Jump", "button"),
      Typing: piece("typing", "Typing", "p"),
      /** The message box. */
      Composer: piece("composer", "Composer", "div"),
    },
  };
})();

export const chatPieces = /* @__PURE__ */ (() => created.pieces)();

/**
 * What the chat around it shows, and what can be done with it, for elements of your own. Use it
 * inside `CalmLensChat.Root`.
 */
export const useCalmLensChat = (): UseCalmLensChatResult => created.useWidget("useCalmLensChat");
