<script setup lang="ts">
import "calmlens/styles.css";
import { MockCalmLensAppClient } from "calmlens/testing";
import { CalmLensUploader, type UploadControllerOptions } from "calmlens/vue";

const createClient: NonNullable<UploadControllerOptions["createClient"]> = (options) =>
  new MockCalmLensAppClient({
    ...options,
    mockOptions: { moderate: () => "blocked", uploader: { maxSizeInBytes: 5_000_000 } },
  });
</script>

<template>
  <CalmLensUploader uploader-id="test-uploader" :create-client="createClient" />
</template>
