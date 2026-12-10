<script lang="ts">
  import { CalmLensVideo } from "calmlens/svelte";

  // Plays the video's adaptive stream where it has one, and its file otherwise, with its preview
  // still as the poster. Other attributes go to the <video>.
  let { src, title }: { src: string; title: string } = $props();
</script>

<CalmLensVideo {src} aria-label={title} width={1280} height={720} />
