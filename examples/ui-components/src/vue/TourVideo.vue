<script setup lang="ts">
import "calmlens/media.css";
import { CalmLensVideo } from "calmlens/vue";

defineProps<{ src: string }>();
</script>

<template>
  <CalmLensVideo :src="src" controls="custom" thumbnails="/videos/tour-thumbnails.vtt" />
</template>
