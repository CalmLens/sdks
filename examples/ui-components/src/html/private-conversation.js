import "calmlens/elements";
import { createThreadChat } from "calmlens/ui";

// A private thread your server created, with the signed-in member in its members. The token endpoint
// signs their author token. CalmLens stores, moderates and delivers the messages.
export function mountPrivateConversation(container, { thread, person }) {
  const connected = createThreadChat({
    projectId: "proj_7Hq2Vn9Lx4Rt6Bp3Kw8M",
    namespace: "matches",
    thread,
    tokenUrl: "/api/author-token",
  });
  const chat = document.createElement("calmlens-chat");
  chat.label = `Chat with ${person}`;
  chat.composer = { attachments: true };
  chat.onSend = connected.send;
  chat.onRetry = connected.retry;
  chat.onReveal = connected.reveal;
  chat.onReport = (message) => connected.report(message);
  chat.onLoadOlder = connected.loadOlder;

  const update = () => {
    const { items, hasOlder, ready, disabled } = connected.getState();
    chat.items = items;
    chat.hasOlder = hasOlder;
    chat.disabled = !ready || disabled;
  };
  connected.subscribe(update);
  update();
  container.replaceChildren(chat);
  // Call this when the conversation closes.
  return connected.destroy;
}
