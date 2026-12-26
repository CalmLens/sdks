<script lang="ts">
  import { CalmLensWaveform, type TimelineRange } from "calmlens/svelte";

  // Plays the part between the handles. Save the range, and pass it back.
  let {
    src,
    title,
    range = $bindable(),
  }: { src: string; title: string; range: TimelineRange } = $props();
  let player = $state<HTMLAudioElement>();
</script>

<audio bind:this={player} src={`${src}/rendered`} preload="metadata"></audio>
<CalmLensWaveform
  media={player}
  {src}
  label={title}
  {range}
  onRangeChange={(next: TimelineRange) => (range = next)}
/>
