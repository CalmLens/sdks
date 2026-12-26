<script lang="ts">
  // The `<video>` or `<audio>` that plays an asset, for `CalmLensVideo`, `CalmLensAudio` and
  // `CalmLensAsset`. Its `onerror` is never that of a stream the file then replaces.
  import { onMount, type Snippet, untrack } from "svelte";
  import type { AudioView } from "../ui/Audio.js";
  import { MediaStreamPlayer } from "../ui/MediaStream.js";
  import type { VideoView } from "../ui/Video.js";

  let {
    view,
    captionsLabel,
    onRefused,
    crossorigin,
    onerror,
    media = $bindable(),
    children,
    ...attributes
  }: {
    view: VideoView | AudioView;
    /** The captions track's label, for a view without one. */
    captionsLabel?: string;
    /** The stream was refused; returns `true` if a fresh URL is on its way. */
    onRefused?: (media: HTMLMediaElement) => boolean;
    crossorigin?: string | null;
    onerror?: (event: Event) => void;
    media?: HTMLMediaElement;
    children?: Snippet;
    [attribute: string]: unknown;
  } = $props();

  const streams = new MediaStreamPlayer((element) => onRefused?.(element) ?? false);
  // A stream plays through the element, so it starts after the render.
  $effect(() => {
    const currentView = view;
    const element = media;
    untrack(() => streams.update(element, currentView));
  });
  onMount(() => () => streams.stop());

  const shared = $derived({
    preload: "metadata",
    ...attributes,
    // A stream sets the element's source itself.
    src: view.stream ? undefined : view.src,
    // The captions come from the CDN, another origin: a track loads only through CORS.
    crossorigin: view.captions ? "anonymous" : (crossorigin ?? undefined),
    onerror: (event: Event) => {
      if (!streams.recover(event.currentTarget as HTMLMediaElement)) onerror?.(event);
    },
  } as Record<string, unknown>);
</script>

{#snippet content()}
  {@render children?.()}
  {#if view.captions}
    <track
      kind="captions"
      src={view.captions.src}
      srclang={view.captions.language}
      label={view.captions.label ?? captionsLabel}
      default
    />
  {/if}
{/snippet}

{#if view.kind === "video"}
  <!-- svelte-ignore a11y_media_has_caption -->
  <video playsinline {...shared} bind:this={media} poster={view.poster}>{@render content()}</video>
{:else}
  <!-- biome-ignore lint/a11y/useMediaCaption: the captions track is added when the audio has one -->
  <audio {...shared} bind:this={media}>{@render content()}</audio>
{/if}
