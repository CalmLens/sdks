<script setup lang="ts">
import "calmlens/comments.css";
import { CalmLensComments } from "calmlens/vue";

defineProps<{ thread: string }>();

async function getToken(): Promise<string | null> {
  const response = await fetch("/api/client-token", { method: "POST" });
  return response.ok ? (await response.json()).token : null;
}

function redirectToSignIn() {
  location.href = `/login?next=${encodeURIComponent(location.pathname)}`;
}
</script>

<template>
  <CalmLensComments
    project-id="proj_7Hq2Vn9Lx4Rt6Bp3Kw8M"
    :thread="thread"
    :get-token="getToken"
    @sign-in-request="redirectToSignIn"
  />
</template>
