<script lang="ts">
  // Plays a video asset: its adaptive (HLS) stream where there is one, otherwise its rendered
  // file, with its preview still as the poster and its captions as a `<track>`. Other attributes
  // go to the `<video>`. With CalmLens's controls, `class` and `style` go to the element around it.
  import { onMount, type Snippet } from "svelte";
  import { mergeClassNames, mergeIcons } from "../ui/context.js";
  import { getVideoView, type VideoOptions } from "../ui/Video.js";
  import { VideoChromeSync } from "../ui/VideoControls.js";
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
    thumbnails,
    keyboardShortcuts,
    icons,
    classNames: ownClassNames,
    locale: ownLocale,
    controls = true,
    class: className,
    style: styleAttr,
    ...attributes
  }: VideoOptions & {
    controls?: boolean | "custom";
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

  const locale = $derived(ownLocale ?? provided?.locale);
  const classNames = $derived(mergeClassNames(provided?.classNames, ownClassNames));
  const allClasses = $derived(
    [className, classNames?.root].filter(Boolean).join(" ") || undefined,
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
      locale,
      viewerClaims: effectiveClaims,
    }),
  );
  let video: HTMLMediaElement | undefined = $state();
  let frame: HTMLElement | undefined = $state();
  const chrome = new VideoChromeSync();
  $effect(() => {
    chrome.update(video as HTMLVideoElement | undefined, frame, {
      thumbnailsUrl: thumbnails,
      keyboardShortcuts,
      icons: mergeIcons(provided?.icons, icons),
      classNames,
      messages: effectiveMessages,
      locale,
    });
  });
  onMount(() => () => chrome.stop());
  const width = $derived(Number(attributes.width) || undefined);

  export function play() {
    return video?.play();
  }

  export function pause() {
    video?.pause();
  }
</script>

{#if controls === "custom"}
  <div
    bind:this={frame}
    class={allClasses}
    style={[width && `width:${width}px`, styleAttr].filter(Boolean).join(";") || undefined}
    data-cl-part="video-frame"
  >
    <PlayerElement {...attributes} {view} controls={false} bind:media={video} data-cl-widget="video" />
  </div>
{:else}
  <PlayerElement
    {...attributes}
    {view}
    {controls}
    bind:media={video}
    class={allClasses}
    style={styleAttr}
    data-cl-widget="video"
  />
{/if}
