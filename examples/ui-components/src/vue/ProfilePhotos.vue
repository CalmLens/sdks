<script setup lang="ts">
import "calmlens/styles.css";
import { CalmLensPhotoEditor, type CalmLensUpload, type EditorPhoto } from "calmlens/vue";

const photos = defineModel<EditorPhoto[]>({ required: true });

// Your server keeps the member's photos. Each call returns them as they are now.
async function savePhotos(method: string, body: object) {
  const response = await fetch("/api/profile/photos", {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error("We couldn't save your photos. Try again.");
  photos.value = await response.json();
}
</script>

<template>
  <CalmLensPhotoEditor
    :photos="photos"
    uploader-id="upl_4Lk8Qw2Xm9Rt5Vb3Nc7P"
    token-url="/api/upload-token"
    :on-add="({ assetId }: CalmLensUpload<File>) => savePhotos('POST', { assetId })"
    :on-remove="({ id }: EditorPhoto) => savePhotos('DELETE', { id })"
    :on-reorder="(ids: string[]) => savePhotos('PUT', { ids })"
  />
</template>
