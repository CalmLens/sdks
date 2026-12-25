<script lang="ts">
  import "calmlens/styles.css";
  import { CalmLensChat, type ChatItem, type ComposerSubmission } from "calmlens/svelte";

  // Your chat service keeps the messages and tells you about new ones. POST /api/chats/:id/messages
  // moderates a message, saves it and delivers it only once it's allowed.
  let {
    chatId,
    person,
    messages,
    onReport,
  }: {
    chatId: string;
    person: string;
    messages: ChatItem[];
    onReport: (message: ChatItem) => void;
  } = $props();

  async function send({ text }: ComposerSubmission) {
    const response = await fetch(`/api/chats/${chatId}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    if (!response.ok) throw new Error("Your message couldn't be sent. Try again.");
  }

  async function reveal(message: ChatItem) {
    return (await fetch(`/api/chats/${chatId}/messages/${message.id}`)).json();
  }
</script>

<CalmLensChat
  label={`Chat with ${person}`}
  items={messages}
  onSend={send}
  onReveal={reveal}
  {onReport}
/>
