<script lang="ts">
  import { CalmLensAudio } from "calmlens/svelte";

  // Plays the audio's adaptive stream where it has one, and its file otherwise, below its
  // waveform. Other attributes go to the <audio>.
  let { src, title }: { src: string; title: string } = $props();
</script>

<CalmLensAudio {src} aria-label={title} />
