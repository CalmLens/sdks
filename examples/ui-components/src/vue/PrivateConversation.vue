<script setup lang="ts">
import "calmlens/styles.css";
import { createThreadChat, type ThreadChat, type ThreadChatState } from "calmlens/ui";
import { CalmLensChat, type ChatItem } from "calmlens/vue";
import { onMounted, onWatcherCleanup, shallowRef, watch } from "vue";

// A private thread your server created, with the signed-in member in its members. The token endpoint
// signs their author token. CalmLens stores, moderates and delivers the messages.
const props = defineProps<{ thread: string; person: string }>();
const chat = shallowRef<ThreadChat>();
const state = shallowRef<ThreadChatState>();

onMounted(() =>
  watch(
    () => props.thread,
    (thread) => {
      const connected = createThreadChat({
        projectId: "proj_7Hq2Vn9Lx4Rt6Bp3Kw8M",
        namespace: "matches",
        thread,
        tokenUrl: "/api/author-token",
      });
      chat.value = connected;
      state.value = connected.getState();
      connected.subscribe(() => {
        state.value = connected.getState();
      });
      onWatcherCleanup(connected.destroy);
    },
    { immediate: true },
  ),
);
</script>

<template>
  <CalmLensChat
    v-if="chat && state"
    :label="`Chat with ${person}`"
    :items="state.items"
    :has-older="state.hasOlder"
    :disabled="!state.ready || state.disabled"
    :composer="{ attachments: true }"
    :on-send="chat.send"
    :on-reveal="chat.reveal"
    :on-load-older="chat.loadOlder"
    @retry="(message: ChatItem) => chat?.retry(message)"
    @report="(message: ChatItem) => chat?.report(message)"
  />
</template>
