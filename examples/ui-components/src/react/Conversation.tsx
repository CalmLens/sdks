import { CalmLensChat, type ChatItem, type ChatOptions } from "calmlens/react";

// Your chat service keeps the messages and tells you about new ones. POST /api/chats/:id/messages
// moderates a message, saves it and delivers it only once it's allowed.
export function Conversation({
  chatId,
  person,
  messages,
  onReport,
}: {
  chatId: string;
  person: string;
  messages: ChatItem[];
  onReport: (message: ChatItem) => void;
}) {
  const send: ChatOptions["onSend"] = async ({ text }) => {
    const response = await fetch(`/api/chats/${chatId}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    if (!response.ok) throw new Error("Your message couldn't be sent. Try again.");
  };

  return (
    <CalmLensChat
      label={`Chat with ${person}`}
      items={messages}
      onSend={send}
      onReveal={async (message) =>
        (await fetch(`/api/chats/${chatId}/messages/${message.id}`)).json()
      }
      onReport={onReport}
    />
  );
}
