<script setup lang="ts">
import "calmlens/reviews.css";
import { CalmLensReviews } from "calmlens/vue";

const props = defineProps<{
  product: { id: string; url: string; name: string };
  getToken: () => Promise<string | null>;
}>();
</script>

<template>
  <CalmLensReviews
    project-id="proj_7Hq2Vn9Lx4Rt6Bp3Kw8M"
    :thread="props.product.id"
    :url="props.product.url"
    :title="props.product.name"
    sort="newest"
    :get-token="props.getToken"
  />
</template>
