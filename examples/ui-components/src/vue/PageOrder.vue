<script setup lang="ts">
import { CalmLensPageStrip } from "calmlens/vue";

// `pages` holds the numbers of the pages to keep, in order. Save it with your own record.
defineProps<{ src: string }>();
const pages = defineModel<number[]>("pages", { required: true });
</script>

<template>
  <CalmLensPageStrip
    :src="`${src}/rendered`"
    label="Pages"
    :pages="pages"
    @pages-change="(next: number[]) => (pages = next)"
  />
</template>
