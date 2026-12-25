<script setup lang="ts">
import { CalmLensAsset, CalmLensComposer, CalmLensUploader } from "calmlens/vue";
import { onScopeDispose, ref, shallowRef } from "vue";
import { ACCEPT, fetchAssetUrl, GALLERY_SIZES, GALLERY_WIDTHS, MAX_FILE_SIZE, playground } from "../playground";

const state = shallowRef(playground.get());
const draft = ref("");
const lastPost = ref<string | null>(null);
onScopeDispose(playground.subscribe((next) => (state.value = next)));
</script>

<template>
  <section class="panel">
    <h2>Upload</h2>
    <CalmLensUploader
      :uploader-id="state.config.uploaderId"
      token-url="/api/upload-token"
      :base-url="state.config.baseUrl"
      :accept="ACCEPT"
      :max-file-size-in-bytes="MAX_FILE_SIZE"
      :multiple="state.multiple"
      @uploaded="(upload) => playground.addUpload(upload, 'Vue')"
    />
  </section>
  <section class="panel">
    <h2>Composer</h2>
    <CalmLensComposer
      v-model="draft"
      :uploader-id="state.config.uploaderId"
      token-url="/api/upload-token"
      :base-url="state.config.baseUrl"
      :accept="ACCEPT"
      :max-file-size-in-bytes="MAX_FILE_SIZE"
      :multiple="state.multiple"
      @submitted="(result) => (lastPost = result.text)"
    />
    <p v-if="lastPost" class="caption">Submitted: {{ lastPost }}</p>
  </section>
  <section class="panel">
    <h2>Gallery</h2>
    <p v-if="state.items.length === 0" class="empty">Uploads that aren't blocked appear here.</p>
    <ul class="gallery">
      <li v-for="item in state.items" :key="item.assetId">
        <CalmLensAsset
          :src="item.src"
          :on-expired="() => fetchAssetUrl(item.assetId)"
          :viewer-claims="{ ageConfirmed: state.ageConfirmed }"
          :alt="item.name"
          :aspect-ratio="item.aspectRatio"
          :image="{ widths: GALLERY_WIDTHS, sizes: GALLERY_SIZES }"
          @age-confirm-request="playground.reveal"
        />
        <p class="caption">
          {{ item.name }} <span class="chip" :data-status="item.status">{{ item.status ?? "submitted" }}</span>
        </p>
      </li>
    </ul>
  </section>
</template>
