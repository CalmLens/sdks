<script setup lang="ts">
import "calmlens/styles.css";
import { CalmLensChat, type ChatItem, type ComposerSubmission } from "calmlens/vue";

// Your chat service keeps the messages and tells you about new ones. POST /api/chats/:id/messages
// moderates a message, saves it and delivers it only once it's allowed.
const props = defineProps<{ chatId: string; person: string; messages: ChatItem[] }>();
const emit = defineEmits<{ report: [message: ChatItem] }>();

async function send({ text }: ComposerSubmission) {
  const response = await fetch(`/api/chats/${props.chatId}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
  if (!response.ok) throw new Error("Your message couldn't be sent. Try again.");
}

async function reveal(message: ChatItem) {
  return (await fetch(`/api/chats/${props.chatId}/messages/${message.id}`)).json();
}
</script>

<template>
  <CalmLensChat
    :label="`Chat with ${person}`"
    :items="messages"
    :on-send="send"
    :on-reveal="reveal"
    @report="(message: ChatItem) => emit('report', message)"
  />
</template>
