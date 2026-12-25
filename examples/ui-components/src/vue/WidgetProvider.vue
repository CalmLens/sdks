<script setup lang="ts">
import "calmlens/styles.css";
import { type CalmLensUpload, CalmLensUploader, provideCalmLens } from "calmlens/vue";

const emit = defineEmits<{
  avatarUploaded: [upload: CalmLensUpload];
  galleryUploaded: [upload: CalmLensUpload];
}>();

provideCalmLens({
  uploaderId: "upl_4Lk8Qw2Xm9Rt5Vb3Nc7P",
  tokenUrl: "/api/calmlens/upload-token",
});
</script>

<template>
  <CalmLensUploader @uploaded="(upload) => emit('avatarUploaded', upload)" />
  <CalmLensUploader multiple @uploaded="(upload) => emit('galleryUploaded', upload)" />
</template>
