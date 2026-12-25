<script setup lang="ts">
import "calmlens/comments.css";
import { CalmLensComments } from "calmlens/vue";

const props = defineProps<{ article: { id: string; url: string; title: string } }>();
const emit = defineEmits<{ countChange: [count: number] }>();
</script>

<template>
  <CalmLensComments
    project-id="proj_7Hq2Vn9Lx4Rt6Bp3Kw8M"
    :thread="props.article.id"
    :url="props.article.url"
    :title="props.article.title"
    @count-change="(count) => emit('countChange', count)"
  />
</template>
