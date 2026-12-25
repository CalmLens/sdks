<script setup lang="ts">
import "calmlens/comments.css";
import { CalmLensComments, type CommentsInitialPage } from "calmlens/vue";

defineProps<{
  projectId: string;
  thread: string;
  initialPage: CommentsInitialPage;
}>();
</script>

<template>
  <CalmLensComments
    :project-id="projectId"
    :thread="thread"
    sort="newest"
    :initial-page="initialPage"
  />
</template>
