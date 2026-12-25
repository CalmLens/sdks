<script setup lang="ts">
import "calmlens/styles.css";
import { CalmLensComments, CalmLensUploader, type WidgetIcons } from "calmlens/vue";

defineProps<{ projectId: string; articleId: string; uploaderId: string }>();

const icons = {
  attach: "M12 4v16M4 12h16",
  remove: "M7 7l10 10M17 7L7 17",
} satisfies WidgetIcons;
</script>

<template>
  <CalmLensComments :project-id="projectId" :thread="articleId" :icons="icons" />
  <CalmLensUploader :uploader-id="uploaderId" :icons="icons" />
</template>
