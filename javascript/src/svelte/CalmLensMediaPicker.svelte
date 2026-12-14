<script lang="ts">
  // Lists a site's folders and assets to choose from: mounts the shared media picker into its
  // element.
  import { onMount, untrack } from "svelte";
  import { createMediaPicker, type MediaPicker, type MediaPickerOptions, renderPickerPreview } from "../ui.js";

  let options: MediaPickerOptions = $props();
  const preview = untrack(() => renderPickerPreview(options));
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

<div bind:this={root} data-cl-widget="picker">{@html preview}</div>
