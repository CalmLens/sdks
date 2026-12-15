<script lang="ts">
  // A page's comment thread: mounts the shared comments widget into its element.
  import { onMount, untrack } from "svelte";
  import {
    COMMENTS_OPTION_NAMES,
    type CommentsInitialPage,
    type CommentsWidget,
    type CommentsWidgetOptions,
    createCommentsWidget,
    mergeIcons,
  } from "../ui/comments/index.js";
  import CalmLensCommentsPreview from "./CalmLensCommentsPreview.svelte";
  import { getCalmLensContext } from "./context.js";

  const OPTION_NAMES: ReadonlySet<string> = new Set(COMMENTS_OPTION_NAMES);

  let {
    initialPage,
    class: className,
    style: styleAttr,
    ...rest
  }: CommentsWidgetOptions & {
    initialPage?: CommentsInitialPage;
    class?: string;
    style?: string;
    [attribute: string]: unknown;
  } = $props();

  const provided = getCalmLensContext();

  const partitioned = $derived.by(() => {
    const options: Record<string, unknown> = {};
    const dom: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(rest)) {
      (OPTION_NAMES.has(key) ? options : dom)[key] = entry;
    }
    const raw = options as unknown as CommentsWidgetOptions;
    const widgetOptions: CommentsWidgetOptions = {
      ...raw,
      baseUrl: raw.baseUrl ?? provided?.baseUrl,
      cdnBaseUrl: raw.cdnBaseUrl ?? provided?.cdnBaseUrl,
      icons: mergeIcons(provided?.icons, raw.icons),
    };
    return { widgetOptions, dom };
  });

  const initial = untrack(() => ({
    page: initialPage,
    projectId: partitioned.widgetOptions.projectId,
    namespace: partitioned.widgetOptions.namespace,
    thread: partitioned.widgetOptions.thread,
    sort: partitioned.widgetOptions.sort,
  }));
  let loaded = $state(false);
  const preview = $derived(
    !loaded &&
      initial.projectId === partitioned.widgetOptions.projectId &&
      initial.namespace === partitioned.widgetOptions.namespace &&
      initial.thread === partitioned.widgetOptions.thread &&
      initial.sort === partitioned.widgetOptions.sort &&
      initial.page,
  );
  let root: HTMLElement | undefined = $state();
  let widget: CommentsWidget | undefined;

  const hiddenStyle = $derived(
    [styleAttr, preview ? "display: none" : undefined].filter(Boolean).join("; ") || undefined,
  );

  export function reload() {
    widget?.reload();
  }

  // Every change of props: the thread loads again only when the project, thread or sort changed.
  $effect(() => {
    const next = partitioned.widgetOptions;
    if (!root) return;
    untrack(() => {
      if (widget) widget.update(next);
      else widget = createCommentsWidget(root!, next, () => {
        loaded = true;
      });
    });
  });
  onMount(() => () => {
    widget?.destroy();
    widget = undefined;
  });
</script>

{#if preview}
  <CalmLensCommentsPreview
    page={preview}
    messages={partitioned.widgetOptions.messages}
    class={className}
    style={styleAttr}
  />
{/if}
<div
  {...partitioned.dom}
  bind:this={root}
  class={className}
  style={hiddenStyle}
  data-cl-widget="comments"
></div>
