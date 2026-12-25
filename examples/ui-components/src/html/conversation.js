import "calmlens/elements";

// Your chat service keeps the messages and tells you about new ones. POST /api/chats/:id/messages
// moderates a message, saves it and delivers it only once it's allowed.
export function mountConversation(container, { chatId, person, messages, onReport }) {
  const chat = document.createElement("calmlens-chat");
  chat.label = `Chat with ${person}`;
  chat.items = messages;
  chat.onSend = async ({ text }) => {
    const response = await fetch(`/api/chats/${chatId}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    if (!response.ok) throw new Error("Your message couldn't be sent. Try again.");
  };
  chat.onReveal = async (message) =>
    (await fetch(`/api/chats/${chatId}/messages/${message.id}`)).json();
  chat.onReport = onReport;
  container.replaceChildren(chat);
  // Set `items` again whenever a message arrives or its status changes.
  return chat;
}
