<script setup lang="ts">
import "calmlens/styles.css";
import type { AssetInfo } from "calmlens/app";
import { CalmLensDocumentViewer } from "calmlens/vue";

defineProps<{ src: string; info: AssetInfo }>();
</script>

<template>
  <div style="height: 600px">
    <CalmLensDocumentViewer :src="src" :asset="info" label="Attachment" />
  </div>
</template>
