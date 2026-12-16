<script lang="ts">
  // Plays a video asset: its adaptive (HLS) stream where there is one, otherwise its rendered
  // file, with its preview still as the poster and its captions as a `<track>`. Other attributes
  // go to the `<video>`.
  import { onMount, type Snippet, untrack } from "svelte";
  import { MediaStreamPlayer } from "../ui/MediaStream.js";
  import { getVideoView, type VideoOptions } from "../ui/Video.js";
  import { getCalmLensContext } from "./context.js";

  let {
    src,
    poster,
    stream,
    lens,
    captions,
    captionsLanguage,
    messages,
    viewerClaims,
    controls = true,
    class: className,
    style: styleAttr,
    crossorigin: userCrossOrigin,
    onerror: userOnError,
    children,
    ...attributes
  }: VideoOptions & {
    controls?: boolean;
    class?: string;
    style?: string;
    crossorigin?: string | null;
    onerror?: (event: Event) => void;
    children?: Snippet;
    [attribute: string]: unknown;
  } = $props();

  const provided = getCalmLensContext();
  const effectiveClaims = $derived(
    provided?.viewerClaims || viewerClaims
      ? { ...provided?.viewerClaims, ...viewerClaims }
      : undefined,
  );
  const effectiveMessages = $derived(
    provided?.messages || messages ? { ...provided?.messages, ...messages } : undefined,
  );

  const view = $derived(
    getVideoView({
      src,
      poster,
      stream,
      lens,
      captions,
      captionsLanguage,
      messages: effectiveMessages,
      viewerClaims: effectiveClaims,
    }),
  );
  let video: HTMLVideoElement | undefined = $state();
  const streams = new MediaStreamPlayer(() => false);

  export function play() {
    return video?.play();
  }

  export function pause() {
    video?.pause();
  }

  $effect(() => {
    const currentView = view;
    const element = video;
    untrack(() => streams.update(element, currentView));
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
  crossorigin={view.captions ? "anonymous" : (userCrossOrigin ?? undefined)}
  class={className}
  style={styleAttr}
  data-cl-widget="video"
  onerror={(event) => {
    if (!streams.recover(event.currentTarget as HTMLVideoElement)) userOnError?.(event);
  }}
>
  {@render children?.()}
  {#if view.captions}
    <track
      kind="captions"
      src={view.captions.src}
      srclang={view.captions.language}
      label={view.captions.label}
      default
    />
  {/if}
</video>
