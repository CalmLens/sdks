<script setup lang="ts">
import "calmlens/styles.css";
import { CalmLensComposer, type ComposerSubmission } from "calmlens/vue";

// Your server answers POST /api/posts by moderating the text, then publishing the post.
async function publish({ text, attachments }: ComposerSubmission) {
  const response = await fetch("/api/posts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, attachments }),
  });
  if (!response.ok) throw new Error("Your post couldn't be published. Try again.");
}
</script>

<template>
  <CalmLensComposer
    uploader-id="upl_4Lk8Qw2Xm9Rt5Vb3Nc7P"
    token-url="/api/upload-token"
    placeholder="Write a post..."
    :on-submit="publish"
  />
</template>
