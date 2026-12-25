import { CalmLensChat } from "calmlens/react";
import { createThreadChat, type ThreadChat } from "calmlens/ui";
import { useEffect, useState, useSyncExternalStore } from "react";

function Messages({ chat, person }: { chat: ThreadChat; person: string }) {
  const { items, hasOlder, ready, disabled } = useSyncExternalStore(
    chat.subscribe,
    chat.getState,
    chat.getState,
  );
  return (
    <CalmLensChat
      label={`Chat with ${person}`}
      items={items}
      hasOlder={hasOlder}
      disabled={!ready || disabled}
      composer={{ attachments: true }}
      onSend={chat.send}
      onRetry={chat.retry}
      onReveal={chat.reveal}
      onReport={(message) => chat.report(message)}
      onLoadOlder={chat.loadOlder}
    />
  );
}

// A private thread your server created, with the signed-in member in its members. The token endpoint
// signs their author token. CalmLens stores, moderates and delivers the messages.
export function PrivateConversation({ thread, person }: { thread: string; person: string }) {
  const [chat, setChat] = useState<ThreadChat>();
  useEffect(() => {
    const connected = createThreadChat({
      projectId: "proj_7Hq2Vn9Lx4Rt6Bp3Kw8M",
      namespace: "matches",
      thread,
      tokenUrl: "/api/author-token",
    });
    setChat(connected);
    return connected.destroy;
  }, [thread]);
  return chat ? <Messages chat={chat} person={person} /> : null;
}
