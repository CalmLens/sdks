<script lang="ts">
  // Lists a site's folders and assets to choose from: mounts the shared media picker into its
  // element.
  import { onMount } from "svelte";
  import { createMediaPicker, type MediaPicker, type MediaPickerOptions } from "../ui.js";

  let options: MediaPickerOptions = $props();
  let root: HTMLElement | undefined = $state();
  let picker: MediaPicker | undefined;

  // Every change of props: the list loads again only when the site, token or filter changed.
  $effect(() => {
    const next = { ...options };
    if (!root) return;
    if (picker) picker.update(next);
    else picker = createMediaPicker(root, next);
  });
  onMount(() => () => {
    picker?.destroy();
    picker = undefined;
  });
</script>

<!-- The picker owns the element's children; Svelte renders none. -->
<div bind:this={root} class="calmlens-picker"></div>
