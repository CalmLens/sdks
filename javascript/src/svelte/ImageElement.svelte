<script lang="ts">
  // The `<img>` that shows an asset, for `CalmLensImage` and `CalmLensAsset`. Its `onload` and
  // `onerror` are never those of what shows while it waits.
  import { untrack } from "svelte";
  import type { ImageView } from "../ui/Image.js";
  import { hasFailed, PendingImage } from "../ui/PendingImage.js";

  let {
    view,
    waits = true,
    onRefused,
    onload,
    onerror,
    image = $bindable(),
    ...attributes
  }: {
    view: ImageView;
    /** Whether it waits for an image that CalmLens can't serve yet. */
    waits?: boolean;
    /** It stopped waiting, as the image was refused. */
    onRefused?: () => void;
    onload?: (event: Event) => void;
    onerror?: (event: Event) => void;
    image?: HTMLImageElement;
    [attribute: string]: unknown;
  } = $props();

  let loaded = $state(false);
  const pending = new PendingImage(() => onRefused?.());
  const src = $derived(view.src);

  $effect(() => {
    // A new image loads afresh; one already loaded (from the cache) shows at once.
    void src;
    const isWaiting = waits;
    loaded = untrack(() => Boolean(image?.complete && image.naturalWidth > 0));
    untrack(() => {
      if (!image || !isWaiting) return;
      if (!loaded) pending.begin(image, view);
      // One that failed before hydration fires no `error`.
      if (hasFailed(image)) pending.failed(image, view);
    });
    return () => pending.stop();
  });
</script>

<!-- `loading` and `sizes` go before `srcset` and `src`, so a lazy image isn't fetched eagerly. -->
<!-- svelte-ignore a11y_missing_attribute -->
<img
  {...attributes}
  bind:this={image}
  loading={view.loading}
  decoding={view.decoding}
  fetchpriority={view.fetchPriority}
  sizes={view.sizes}
  srcset={view.srcSet}
  src={view.src}
  width={view.width}
  height={view.height}
  data-cl-loaded={loaded ? "" : undefined}
  onload={(event) => {
    if (pending.waiting) return;
    loaded = true;
    onload?.(event);
  }}
  onerror={(event) => {
    if (pending.waiting) return;
    if (waits) pending.failed(event.currentTarget as HTMLImageElement, view);
    onerror?.(event);
  }}
/>
