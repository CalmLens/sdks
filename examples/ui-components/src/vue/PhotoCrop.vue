<script setup lang="ts">
import { CalmLensCropper, type ImageCrop } from "calmlens/vue";
import { ref } from "vue";

// Save the crop with your own record: the uploaded image stays as it is.
defineProps<{ src: string; alt: string }>();
const emit = defineEmits<{ save: [crop: ImageCrop] }>();
const crop = ref<ImageCrop>();
</script>

<template>
  <CalmLensCropper
    :src="`${src}/rendered`"
    :label="alt"
    :value="crop"
    @change="(next: ImageCrop) => (crop = next)"
  />
  <button type="button" :disabled="!crop" @click="crop && emit('save', crop)">Save</button>
</template>
