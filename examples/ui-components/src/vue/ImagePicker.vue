<script setup lang="ts">
import type { PickedAsset } from "calmlens/vue";
import { CalmLensMediaPicker } from "calmlens/vue";

// Your server answers POST /api/calmlens/picker-token with { token } for a signed-in editor.
defineProps<{ projectId: string }>();
const emit = defineEmits<{ picked: [assets: PickedAsset[]]; close: [] }>();
</script>

<template>
  <CalmLensMediaPicker
    :project-id="projectId"
    token-url="/api/calmlens/picker-token"
    accept="image/*"
    multiple
    @select="(assets: PickedAsset[]) => emit('picked', assets)"
    @cancel="emit('close')"
  />
</template>
