<script setup lang="ts">
import { CalmLensImage } from "calmlens/vue";

// The asset URL is public, or signed by your server for a private asset. The browser picks the
// smallest width that fills the image's laid-out size; the blurred placeholder shows until it loads.
defineProps<{ src: string; name: string }>();
</script>

<template>
  <CalmLensImage
    :src="src"
    :alt="name"
    :width="1600"
    :height="1200"
    sizes="(min-width: 768px) 50vw, 100vw"
    :transform="{ format: 'auto' }"
  />
</template>
