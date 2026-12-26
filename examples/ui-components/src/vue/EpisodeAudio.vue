<script setup lang="ts">
import { CalmLensAudio } from "calmlens/vue";

// Plays the audio's adaptive stream where it has one, and its file otherwise, below its waveform.
// Other attributes go to the <audio>.
defineProps<{ src: string; title: string }>();
</script>

<template>
  <CalmLensAudio :src="src" :aria-label="title" />
</template>
