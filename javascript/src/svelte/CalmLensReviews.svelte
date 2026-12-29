<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { withProvidedLook } from "../ui/context.js";
  import {
    createReviewsWidget,
    REVIEWS_OPTION_NAMES,
    type ReviewsInitialPage,
    type ReviewsWidget,
    type ReviewsWidgetOptions,
  } from "../ui/reviews/index.js";
  import CalmLensReviewsPreview from "./CalmLensReviewsPreview.svelte";
  import { getCalmLensContext } from "./context.js";

  const OPTION_NAMES: ReadonlySet<string> = new Set(REVIEWS_OPTION_NAMES);

  let {
    initialPage,
    class: className,
    style: styleAttr,
    ...rest
  }: ReviewsWidgetOptions & {
    initialPage?: ReviewsInitialPage;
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
    const raw = options as unknown as ReviewsWidgetOptions;
    const widgetOptions: ReviewsWidgetOptions = {
      ...raw,
      baseUrl: raw.baseUrl ?? provided?.baseUrl,
      cdnBaseUrl: raw.cdnBaseUrl ?? provided?.cdnBaseUrl,
      ...withProvidedLook(provided, raw),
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
      initial.sort === partitioned.widgetOptions.sort,
  );
  let root: HTMLElement | undefined = $state();
  let widget: ReviewsWidget | undefined;

  export function reload() {
    widget?.reload();
  }

  $effect(() => {
    const next = partitioned.widgetOptions;
    if (!root) return;
    untrack(() => {
      if (widget) widget.update(next);
      else
        widget = createReviewsWidget(root!, next, () => {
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
  <CalmLensReviewsPreview
    page={initial.page}
    messages={partitioned.widgetOptions.messages}
    icons={partitioned.widgetOptions.icons}
    options={partitioned.widgetOptions}
    class={className}
    style={styleAttr}
  />
{/if}
<div
  {...partitioned.dom}
  bind:this={root}
  class={className}
  style={styleAttr}
  style:display={preview ? "none" : null}
></div>
