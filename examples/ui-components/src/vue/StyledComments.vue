<script setup lang="ts">
import "calmlens/comments.css";
import { CalmLensComments } from "calmlens/vue";

defineProps<{ thread: string }>();
</script>

<template>
  <CalmLensComments
    project-id="proj_7Hq2Vn9Lx4Rt6Bp3Kw8M"
    :thread="thread"
    :class-names="{ root: 'discussion', comment: 'discussion-post' }"
  />
</template>
