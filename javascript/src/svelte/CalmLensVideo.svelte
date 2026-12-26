<script lang="ts">
  // Plays a video asset: its adaptive (HLS) stream where there is one, otherwise its rendered
  // file, with its preview still as the poster and its captions as a `<track>`. Other attributes
  // go to the `<video>`.
  import type { Snippet } from "svelte";
  import { getVideoView, type VideoOptions } from "../ui/Video.js";
  import { getCalmLensContext } from "./context.js";
  import PlayerElement from "./PlayerElement.svelte";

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
    ...attributes
  }: VideoOptions & {
    controls?: boolean;
    class?: string;
    style?: string;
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
  let video: HTMLMediaElement | undefined = $state();

  export function play() {
    return video?.play();
  }

  export function pause() {
    video?.pause();
  }
</script>

<PlayerElement
  {...attributes}
  {view}
  {controls}
  bind:media={video}
  class={className}
  style={styleAttr}
  data-cl-widget="video"
/>
