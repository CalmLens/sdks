<script lang="ts">
  // Plays a video asset: its adaptive (HLS) stream where there is one, otherwise its rendered
  // file, with its preview still as the poster and its captions as a `<track>`. Other attributes
  // go to the `<video>`.
  import { onMount, type Snippet } from "svelte";
  import { getVideoView, MediaStreamPlayer, type VideoOptions } from "../ui.js";

  let {
    src,
    poster,
    stream,
    lens,
    captions,
    messages,
    viewerClaims,
    controls = true,
    class: className,
    children,
    ...attributes
  }: VideoOptions & {
    controls?: boolean;
    class?: string;
    children?: Snippet;
    [attribute: string]: unknown;
  } = $props();

  const view = $derived(getVideoView({ src, poster, stream, lens, captions, messages, viewerClaims }));
  let video: HTMLVideoElement | undefined = $state();
  const streams = new MediaStreamPlayer(() => false);

  $effect(() => {
    streams.update(video, view);
  });
  onMount(() => () => streams.stop());
</script>

<!-- biome-ignore lint/a11y/useMediaCaption: the captions track is added when the video has one -->
<video
  playsinline
  preload="metadata"
  {...attributes}
  bind:this={video}
  {controls}
  src={view.stream ? undefined : view.src}
  poster={view.poster}
  crossorigin={view.captions ? "anonymous" : undefined}
  class={className ? `calmlens-video ${className}` : "calmlens-video"}
  onerror={(event) => streams.recover(event.currentTarget as HTMLVideoElement)}
>
  {@render children?.()}
  {#if view.captions}
    <track kind="captions" src={view.captions.src} label={view.captions.label} default />
  {/if}
</video>
