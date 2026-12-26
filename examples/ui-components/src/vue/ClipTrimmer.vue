<script setup lang="ts">
import { CalmLensWaveform, type TimelineRange } from "calmlens/vue";
import { ref } from "vue";

// Plays the part between the handles. Save the range, and pass it back.
defineProps<{ src: string; title: string }>();
const range = defineModel<TimelineRange>("range", { required: true });
const player = ref<HTMLAudioElement | null>(null);
</script>

<template>
  <audio ref="player" :src="`${src}/rendered`" preload="metadata" />
  <CalmLensWaveform
    :media="player"
    :src="src"
    :label="title"
    :range="range"
    @range-change="(next: TimelineRange) => (range = next)"
  />
</template>
