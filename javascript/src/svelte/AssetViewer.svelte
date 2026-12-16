<script lang="ts">
  // Mounts one of the shared asset viewers (preview) into its element; the named viewer
  // components wrap it.
  import { onMount, untrack } from "svelte";
  import { mergeIcons, type WidgetIcons } from "../ui/Icons.js";
  import { renderViewerPreview } from "../ui/ServerPreview.js";
  import { ASSET_VIEWERS, type AssetViewer, type AssetViewerName } from "../ui/viewers/index.js";
  import { getCalmLensContext } from "./context.js";

  const VIEWER_OPTION_NAMES = new Set<string>([
    "src",
    "asset",
    "onExpired",
    "onUnavailable",
    "viewerClaims",
    "label",
    "icons",
    "messages",
    "text",
    "getText",
    "pageSize",
    "pdf",
    "initialPage",
  ]);

  let {
    kind,
    class: className,
    style: styleAttr,
    ...rest
  }: {
    kind: AssetViewerName;
    class?: string;
    style?: string;
    [attribute: string]: unknown;
  } = $props();

  const provided = getCalmLensContext();

  const partitioned = $derived.by(() => {
    const options: Record<string, unknown> = {};
    const dom: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(rest)) {
      (VIEWER_OPTION_NAMES.has(key) ? options : dom)[key] = entry;
    }
    const viewerClaims =
      provided?.viewerClaims || options.viewerClaims
        ? { ...provided?.viewerClaims, ...(options.viewerClaims as Record<string, unknown> | undefined) }
        : undefined;
    const messages =
      provided?.messages || options.messages
        ? { ...provided?.messages, ...(options.messages as Record<string, unknown> | undefined) }
        : undefined;
    const icons = mergeIcons(provided?.icons, options.icons as WidgetIcons | undefined);
    const viewerOptions = {
      ...options,
      ...(viewerClaims ? { viewerClaims } : {}),
      ...(messages ? { messages } : {}),
      ...(icons ? { icons } : {}),
    };
    return { viewerOptions, dom };
  });

  const preview = untrack(() => renderViewerPreview(kind, partitioned.viewerOptions as never));
  let root: HTMLElement | undefined = $state();
  let viewer: AssetViewer<never> | undefined;

  // Every change of props: the viewer loads again only when what it shows changed.
  $effect(() => {
    const next = partitioned.viewerOptions as never;
    if (!root) return;
    untrack(() => {
      if (viewer) viewer.update(next);
      else viewer = ASSET_VIEWERS[kind](root!, next) as AssetViewer<never>;
    });
  });
  onMount(() => () => {
    viewer?.destroy();
    viewer = undefined;
  });
</script>

<div
  {...partitioned.dom}
  bind:this={root}
  class={className}
  style={styleAttr}
  data-cl-widget="viewer"
  data-cl-kind={kind}
>
  {@html preview}
</div>
