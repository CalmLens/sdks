<script setup lang="ts">
import "calmlens/uploader.css";
import { CalmLensUploader } from "calmlens/vue";
</script>

<template>
  <CalmLensUploader
    uploader-id="upl_4Lk8Qw2Xm9Rt5Vb3Nc7P"
    token-url="/api/upload-token"
    accept="image/*"
    :resize="{ maxWidth: 2560, maxHeight: 2560 }"
  />
</template>
