<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { mergeIcons } from "../ui/Icons.js";
  import { serverTheme, styleText } from "../ui/ServerTheme.js";
  import { timelineRoot } from "../ui/timeline/index.js";
  import {
    createWaveform,
    renderWaveformPreview,
    WAVEFORM_OPTION_NAMES,
    type WaveformOptions,
    type WaveformWidget,
  } from "../ui/waveform/index.js";
  import { getCalmLensContext } from "./context.js";

  const OPTION_NAMES: ReadonlySet<string> = new Set(WAVEFORM_OPTION_NAMES);

  let props: WaveformOptions & { [attribute: string]: unknown } = $props();
  const provided = getCalmLensContext();

  const parts = $derived.by(() => {
    const given: Record<string, unknown> = {};
    const attributes: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(props)) {
      if (!OPTION_NAMES.has(key)) attributes[key] = value;
      // A list in `$state` changes in place, and the widget compares it with what it had.
      else if (value !== undefined) given[key] = Array.isArray(value) ? [...value] : value;
    }
    const options = {
      viewerClaims: provided?.viewerClaims,
      messages: provided?.messages,
      theme: provided?.theme,
      ...given,
      icons: mergeIcons(provided?.icons, given.icons as WaveformOptions["icons"]),
    } as unknown as WaveformOptions;
    return { options, attributes };
  });

  const preview = untrack(() => renderWaveformPreview(parts.options));
  const { style: themeStyle, ...scheme } = untrack(() => serverTheme(parts.options));
  const style = $derived(
    [styleText(themeStyle), parts.attributes.style].filter(Boolean).join(";") || undefined,
  );
  let root: HTMLElement | undefined = $state();
  let widget: WaveformWidget | undefined;

  export function play() {
    widget?.play();
  }
  export function pause() {
    widget?.pause();
  }

  $effect(() => {
    const { options } = parts;
    if (!root) return;
    untrack(() => {
      if (widget) widget.update(options);
      else widget = createWaveform(root!, options);
    });
  });
  onMount(() => () => {
    widget?.destroy();
    widget = undefined;
  });
</script>

<div {...scheme} {...timelineRoot(parts.options)} {...parts.attributes} {style} bind:this={root} data-cl-widget="waveform">{@html preview}</div>
