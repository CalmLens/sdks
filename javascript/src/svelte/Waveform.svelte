<script lang="ts">
  // Audio's waveform: the preview still, with the played part of its peaks drawn over it.
  import { getPeakHeights } from "../ui/Asset.js";
  import { type AudioView, seekToClick } from "../ui/Audio.js";
  import { adoptFailure } from "../ui/PendingImage.js";

  let {
    view,
    media,
    played,
  }: {
    view: AudioView;
    media?: HTMLMediaElement;
    /** How much has played, in percent. */
    played: number;
  } = $props();

  let image: HTMLImageElement | undefined = $state();
  let failedUrl: string | undefined = $state();
  const url = $derived(view.waveformUrl === failedUrl ? undefined : view.waveformUrl);
  const heights = $derived(view.peaks ? getPeakHeights(view.peaks) : []);
  $effect(() => {
    const { waveformUrl } = view;
    adoptFailure(image, () => {
      failedUrl = waveformUrl;
    });
  });
</script>

{#if url || view.peaks}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <!-- biome-ignore lint/a11y/noStaticElementInteractions: pointer seek convenience on decorative waveform; native audio controls provide keyboard seek -->
  <div data-cl-part="asset-waveform" onclick={(event) => seekToClick(media, event)}>
    {#if url}
      <img
        bind:this={image}
        data-cl-part="asset-wave"
        src={url}
        alt=""
        aria-hidden="true"
        onerror={() => {
          failedUrl = url;
        }}
      />
    {/if}
    {#if view.peaks}
      <!-- Decorative: the audio element's own controls report its progress. -->
      <div data-cl-part="asset-progress" aria-hidden="true" style:--calmlens-played={`${played}%`}>
        <div data-cl-part="asset-peaks">
          {#each heights as height}<span style:height={`${height}%`}></span>{/each}
        </div>
        <div data-cl-part="asset-peaks" data-cl-played="">
          {#each heights as height}<span style:height={`${height}%`}></span>{/each}
        </div>
      </div>
    {/if}
  </div>
{/if}
