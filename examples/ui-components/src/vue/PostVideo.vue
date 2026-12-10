<script setup lang="ts">
import { CalmLensVideo } from "calmlens/vue";

// Plays the video's adaptive stream where it has one, and its file otherwise, with its preview
// still as the poster. Other attributes go to the <video>.
defineProps<{ src: string; title: string }>();
</script>

<template>
  <CalmLensVideo :src="src" :aria-label="title" width="1280" height="720" />
</template>
