<script setup lang="ts">
import "calmlens/comments.css";
import { es } from "calmlens/locales/es";
import { CalmLensComments } from "calmlens/vue";

defineProps<{ thread: string }>();
</script>

<template>
  <CalmLensComments project-id="proj_7Hq2Vn9Lx4Rt6Bp3Kw8M" :thread="thread" :locale="es" />
</template>
