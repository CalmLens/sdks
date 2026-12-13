<script lang="ts">
  // Text and media composer widget: mounts the shared composer into its element.
  import { onMount, untrack } from "svelte";
  import {
    type ComposerOptions,
    type ComposerWidget,
    createComposer,
    renderComposerPreview,
  } from "../ui.js";

  let options: ComposerOptions = $props();
  const preview = untrack(() => renderComposerPreview(options));
  let root: HTMLElement | undefined = $state();
  let composer: ComposerWidget | undefined;

  $effect(() => {
    const next = { ...options };
    if (!root) return;
    if (composer) composer.update(next);
    else composer = createComposer(root, next);
  });
  onMount(() => () => {
    composer?.destroy();
    composer = undefined;
  });
</script>

<div bind:this={root} class="calmlens-composer-host">{@html preview}</div>
