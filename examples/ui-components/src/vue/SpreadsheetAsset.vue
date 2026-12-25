<script setup lang="ts">
import "calmlens/styles.css";
import { CalmLensAsset } from "calmlens/vue";

const props = defineProps<{ assetId: string; src: string }>();

async function getText(): Promise<string> {
  const response = await fetch(`/api/spreadsheets/${props.assetId}/text`);
  if (!response.ok) throw new Error("Spreadsheet text unavailable");
  return response.text();
}
</script>

<template>
  <CalmLensAsset :src="src" :spreadsheet="{ getText }" />
</template>
