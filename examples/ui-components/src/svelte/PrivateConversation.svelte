<script lang="ts">
  import "calmlens/styles.css";
  import { CalmLensChat } from "calmlens/svelte";
  import { createThreadChat, type ThreadChat, type ThreadChatState } from "calmlens/ui";

  // A private thread your server created, with the signed-in member in its members. The token endpoint
  // signs their author token. CalmLens stores, moderates and delivers the messages.
  let { thread, person }: { thread: string; person: string } = $props();
  let chat = $state.raw<ThreadChat>();
  let current = $state.raw<ThreadChatState>();

  $effect(() => {
    const connected = createThreadChat({
      projectId: "proj_7Hq2Vn9Lx4Rt6Bp3Kw8M",
      namespace: "matches",
      thread,
      tokenUrl: "/api/author-token",
    });
    chat = connected;
    current = connected.getState();
    connected.subscribe(() => {
      current = connected.getState();
    });
    return connected.destroy;
  });
</script>

{#if chat && current}
  {@const connected = chat}
  <CalmLensChat
    label={`Chat with ${person}`}
    items={current.items}
    hasOlder={current.hasOlder}
    disabled={!current.ready || current.disabled}
    composer={{ attachments: true }}
    onSend={connected.send}
    onRetry={connected.retry}
    onReveal={connected.reveal}
    onReport={(message) => connected.report(message)}
    onLoadOlder={connected.loadOlder}
  />
{/if}
