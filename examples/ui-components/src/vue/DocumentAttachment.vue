<script setup lang="ts">
import "calmlens/styles.css";
import type { AssetInfo } from "calmlens/app";
import { CalmLensDocument } from "calmlens/vue";

defineProps<{ src: string; info: AssetInfo }>();
</script>

<template>
  <div style="height: 600px">
    <CalmLensDocument :src="src" :asset="info" label="Attachment" />
  </div>
</template>
