<script lang="ts">
  import "calmlens/media.css";
  import { CalmLensVideo } from "calmlens/svelte";

  let { src }: { src: string } = $props();
</script>

<CalmLensVideo {src} controls="custom" thumbnails="/videos/tour-thumbnails.vtt" />
