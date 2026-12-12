<script lang="ts">
  // A page's comment thread: mounts the shared comments widget into its element.
  import { onMount, untrack } from "svelte";
  import {
    type CommentsInitialPage,
    type CommentsWidget,
    type CommentsWidgetOptions,
    createCommentsWidget,
    renderCommentsPreview,
  } from "../ui.js";

  let { initialPage, ...options }: CommentsWidgetOptions & { initialPage?: CommentsInitialPage } = $props();
  const initial = untrack(() => ({
    page: initialPage,
    project: options.project,
    namespace: options.namespace,
    thread: options.thread,
    sort: options.sort,
  }));
  let loaded = $state(false);
  const preview = $derived(
    !loaded &&
    initial.project === options.project &&
    initial.namespace === options.namespace &&
    initial.thread === options.thread &&
    initial.sort === options.sort &&
    initial.page,
  );
  let root: HTMLElement | undefined = $state();
  let widget: CommentsWidget | undefined;

  // Every change of props: the thread loads again only when the project, thread or sort changed.
  $effect(() => {
    const next = { ...options };
    if (!root) return;
    if (widget) widget.update(next);
    else widget = createCommentsWidget(root, next, () => { loaded = true; });
  });
  onMount(() => () => {
    widget?.destroy();
    widget = undefined;
  });
</script>

{#if preview}
  <div class="calmlens-comments">{@html renderCommentsPreview(preview, options.messages)}</div>
{/if}
<div bind:this={root} class="calmlens-comments" style:display={preview ? "none" : undefined}></div>
