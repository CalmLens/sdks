<script setup lang="ts">
import "calmlens/styles.css";
import { type CalmLensUpload, CalmLensUploader } from "calmlens/vue";

const emit = defineEmits<{ uploaded: [upload: CalmLensUpload] }>();
</script>

<template>
  <CalmLensUploader
    uploader-id="upl_4Lk8Qw2Xm9Rt5Vb3Nc7P"
    token-url="/api/upload-token"
    accept="image/*"
    :max-file-size-in-bytes="10 * 1024 * 1024"
    @uploaded="(upload) => emit('uploaded', upload)"
  />
</template>
