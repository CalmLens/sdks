<script lang="ts">
  // Plays an audio asset: its adaptive (HLS) stream where there is one, otherwise its rendered
  // file, with its waveform as its controls. `class` and `style` go to the element around both, and other
  // attributes to the `<audio>`.
  import type { Snippet } from "svelte";
  import { type AudioOptions, getAudioView } from "../ui/Audio.js";
  import { mergeIcons } from "../ui/Icons.js";
  import CalmLensWaveform from "./CalmLensWaveform.svelte";
  import { getCalmLensContext } from "./context.js";
  import PlayerElement from "./PlayerElement.svelte";

  let {
    src,
    waveform = true,
    peaks,
    stream,
    captions,
    captionsLanguage,
    messages,
    locale: ownLocale,
    icons,
    viewerClaims,
    controls = true,
    class: className,
    style: styleAttr,
    ...attributes
  }: AudioOptions & {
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
  const locale = $derived(ownLocale ?? provided?.locale);
  const view = $derived(
    getAudioView({
      src,
      waveform,
      peaks,
      stream,
      captions,
      captionsLanguage,
      messages: effectiveMessages,
      locale,
      viewerClaims: effectiveClaims,
    }),
  );
  let audio: HTMLMediaElement | undefined = $state();

  export function play() {
    return audio?.play();
  }

  export function pause() {
    audio?.pause();
  }
</script>

<div class={className} style={styleAttr} data-cl-widget="audio">
  {#if waveform}
    <CalmLensWaveform
      media={audio}
      {src}
      {peaks}
      viewerClaims={effectiveClaims}
      messages={effectiveMessages}
      {locale}
      icons={mergeIcons(provided?.icons, icons)}
      label={attributes["aria-label"] as string | undefined}
      trackOnly={!controls}
      theme={null}
    />
  {/if}
  <PlayerElement
    {...attributes}
    {view}
    controls={controls && !waveform}
    bind:media={audio}
  />
</div>
