<script setup lang="ts">
import "calmlens/styles.css";
import { CalmLensReviewQueue, type ReviewQueueOptions } from "calmlens/vue";

// Your server checks that the caller is a reviewer before it answers either request.
const load: ReviewQueueOptions["load"] = async (cursor) => {
  const response = await fetch(`/api/reviews?${new URLSearchParams(cursor ? { cursor } : {})}`);
  if (!response.ok) throw new Error("We couldn't load the queue.");
  return response.json();
};

const decide: ReviewQueueOptions["onDecide"] = async (item, { decision, note }) => {
  const response = await fetch(`/api/reviews/${item.id}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ decision, note }),
  });
  if (!response.ok) throw new Error("We couldn't save that decision. Try again.");
};
</script>

<template>
  <CalmLensReviewQueue :load="load" :on-decide="decide" />
</template>
