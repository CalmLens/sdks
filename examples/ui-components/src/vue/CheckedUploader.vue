<script setup lang="ts">
import "calmlens/styles.css";
import { CalmLensUploader } from "calmlens/vue";

async function checkAvatar({ assetId }: { assetId: string }) {
  const { ok } = await fetch(`/api/avatar-check/${assetId}`).then((response) => response.json());
  return ok ? undefined : "You've used this picture before. Choose a different one.";
}
</script>

<template>
  <CalmLensUploader
    uploader-id="avatars"
    token-url="/api/upload-token"
    :check-upload="checkAvatar"
  />
</template>
