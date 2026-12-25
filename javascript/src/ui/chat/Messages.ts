/** The text the chat widget shows. `{name}` placeholders are filled in when shown. */
export interface ChatMessages {
  /** Accessible name of the list of messages when no `label` is given. */
  label: string;
  empty: string;
  /** Read out before the reader's own messages. */
  you: string;
  /** Read out before a message with no `author`. */
  them: string;
  loadOlder: string;
  /** Moves to the newest message, when some arrived while the reader was further up. */
  newMessages: string;
  sending: string;
  held: string;
  refused: string;
  failed: string;
  read: string;
  retry: string;
  covered: string;
  reveal: string;
  revealFailed: string;
  /** `{name}` is the message's author. */
  report: string;
  /** `{name}` is the message's author. */
  react: string;
  /** Accessible name of a message's reactions, and of the ones to choose from. */
  reactions: string;
  reactFailed: string;
  /** `{name}` is who's typing. */
  typing: string;
  typingSeveral: string;
  photo: string;
  video: string;
  audio: string;
  file: string;
  today: string;
  yesterday: string;
  composerLabel: string;
  composerPlaceholder: string;
  send: string;
  emptyMessage: string;
  sendFailed: string;
  [key: string]: string;
}

export const DEFAULT_CHAT_MESSAGES: ChatMessages = {
  label: "Messages",
  empty: "No messages yet.",
  you: "You",
  them: "Them",
  loadOlder: "Show earlier messages",
  newMessages: "New messages",
  sending: "Sending…",
  held: "Being checked before it's delivered",
  refused: "Not sent. It may break our community guidelines.",
  failed: "Not sent. We couldn't check it.",
  read: "Read",
  retry: "Try again",
  covered: "This message may be sensitive.",
  reveal: "Show message",
  revealFailed: "We couldn't show this message.",
  report: "Report message from {name}",
  react: "React to message from {name}",
  reactions: "Reactions",
  reactFailed: "We couldn't save your reaction.",
  typing: "{name} is typing…",
  typingSeveral: "Several people are typing…",
  photo: "Photo",
  video: "Video",
  audio: "Voice message",
  file: "File",
  today: "Today",
  yesterday: "Yesterday",
  composerLabel: "Message",
  composerPlaceholder: "Write a message",
  send: "Send",
  emptyMessage: "Write a message first.",
  sendFailed: "Your message couldn't be sent. Try again.",
};
