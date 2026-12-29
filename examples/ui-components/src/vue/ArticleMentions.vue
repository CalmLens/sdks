<script setup lang="ts">
import "calmlens/comments.css";
import { CalmLensComments } from "calmlens/vue";

defineProps<{ thread: string }>();

const mentions = {
  search: async (query: string) =>
    (await fetch(`/api/people?q=${encodeURIComponent(query)}`)).json(),
  getUrl: (handle: string) => `/people/${handle}`,
};
</script>

<template>
  <CalmLensComments
    project-id="proj_7Hq2Vn9Lx4Rt6Bp3Kw8M"
    :thread="thread"
    :mentions="mentions"
  />
</template>
