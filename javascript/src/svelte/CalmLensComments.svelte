<script lang="ts">
  // A page's comment thread: mounts the shared comments widget into its element.
  import { onMount } from "svelte";
  import {
    type CommentsWidget,
    type CommentsWidgetOptions,
    createCommentsWidget,
  } from "../ui.js";

  let options: CommentsWidgetOptions = $props();
  let root: HTMLElement | undefined = $state();
  let widget: CommentsWidget | undefined;

  // Every change of props: the thread loads again only when the site, thread or sort changed.
  $effect(() => {
    const next = { ...options };
    if (!root) return;
    if (widget) widget.update(next);
    else widget = createCommentsWidget(root, next);
  });
  onMount(() => () => {
    widget?.destroy();
    widget = undefined;
  });
</script>

<!-- The widget owns the element's children; Svelte renders none. -->
<div bind:this={root} class="calmlens-comments"></div>
