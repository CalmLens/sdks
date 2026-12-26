<script lang="ts">
  // Plays an audio asset: its adaptive (HLS) stream where there is one, otherwise its rendered
  // file, below its waveform. `class` and `style` go to the element around both, and other
  // attributes to the `<audio>`.
  import type { Snippet } from "svelte";
  import { getPlayedPercent } from "../ui/Asset.js";
  import { type AudioOptions, getAudioView } from "../ui/Audio.js";
  import { getCalmLensContext } from "./context.js";
  import PlayerElement from "./PlayerElement.svelte";
  import Waveform from "./Waveform.svelte";

  let {
    src,
    waveform,
    peaks,
    stream,
    captions,
    captionsLanguage,
    messages,
    viewerClaims,
    controls = true,
    class: className,
    style: styleAttr,
    ontimeupdate,
    ...attributes
  }: AudioOptions & {
    controls?: boolean;
    class?: string;
    style?: string;
    ontimeupdate?: (event: Event) => void;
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
    getAudioView({
      src,
      waveform,
      peaks,
      stream,
      captions,
      captionsLanguage,
      messages: effectiveMessages,
      viewerClaims: effectiveClaims,
    }),
  );
  let audio: HTMLMediaElement | undefined = $state();
  let played = $state(0);
  const playedSrc = $derived(view.src);
  $effect.pre(() => {
    void playedSrc;
    played = 0;
  });

  export function play() {
    return audio?.play();
  }

  export function pause() {
    audio?.pause();
  }
</script>

<div class={className} style={styleAttr} data-cl-widget="audio">
  <Waveform {view} media={audio} {played} />
  <PlayerElement
    {...attributes}
    {view}
    {controls}
    bind:media={audio}
    ontimeupdate={(event: Event) => {
      played = getPlayedPercent(event.currentTarget as HTMLMediaElement);
      ontimeupdate?.(event);
    }}
  />
</div>
