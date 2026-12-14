<script lang="ts">
  // Mounts one of the shared asset viewers (preview) into its element; the named viewer
  // components wrap it.
  import { onMount, untrack } from "svelte";
  import { ASSET_VIEWERS, type AssetViewer, type AssetViewerName, renderViewerPreview } from "../ui.js";

  let { kind, ...options }: { kind: AssetViewerName } & Record<string, unknown> = $props();
  const preview = untrack(() => renderViewerPreview(kind, options as never));
  let root: HTMLElement | undefined = $state();
  let viewer: AssetViewer<never> | undefined;

  // Every change of props: the viewer loads again only when what it shows changed.
  $effect(() => {
    const next = { ...options } as never;
    if (!root) return;
    if (viewer) viewer.update(next);
    else viewer = ASSET_VIEWERS[kind](root, next) as AssetViewer<never>;
  });
  onMount(() => () => {
    viewer?.destroy();
    viewer = undefined;
  });
</script>

<div bind:this={root} data-cl-widget="viewer" data-cl-kind={kind}>{@html preview}</div>
