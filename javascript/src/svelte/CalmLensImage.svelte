<script lang="ts">
  // A responsive image for an asset URL: `srcset` at several widths, lazy loading and a blurred
  // placeholder while it loads. Other attributes go to the `<img>`.
  import { untrack } from "svelte";
  import {
    getImageView,
    IMAGE_PLACEHOLDER_PROPERTY,
    type ImageOptions,
    placeholderCssValue,
  } from "../ui.js";
  import { getCalmLensContext } from "./context.js";

  let {
    src,
    alt,
    widths,
    sizes,
    lens,
    transform,
    width,
    height,
    eager,
    fetchPriority,
    placeholder,
    viewerClaims,
    class: className,
    style: styleAttr,
    onload: userOnLoad,
    ...attributes
  }: ImageOptions & {
    class?: string;
    style?: string;
    onload?: (event: Event) => void;
    [attribute: string]: unknown;
  } = $props();

  const provided = getCalmLensContext();
  const effectiveClaims = $derived(
    provided?.viewerClaims || viewerClaims
      ? { ...provided?.viewerClaims, ...viewerClaims }
      : undefined,
  );

  const view = $derived(
    getImageView({
      src,
      alt,
      widths,
      sizes,
      lens,
      transform,
      width,
      height,
      eager,
      fetchPriority,
      placeholder,
      viewerClaims: effectiveClaims,
    }),
  );
  let image: HTMLImageElement | undefined = $state();
  let loaded = $state(false);

  const combinedStyle = $derived(
    [
      view.placeholderUrl
        ? `${IMAGE_PLACEHOLDER_PROPERTY}: ${placeholderCssValue(view.placeholderUrl)}`
        : undefined,
      styleAttr,
    ]
      .filter(Boolean)
      .join("; ") || undefined,
  );

  $effect(() => {
    // A new image loads afresh; one already loaded (from the cache) shows at once.
    void view.src;
    loaded = untrack(() => Boolean(image?.complete && image.naturalWidth > 0));
  });
</script>

<!-- `loading` and `sizes` go before `srcset` and `src`, so a lazy image isn't fetched eagerly. -->
<img
  {...attributes}
  bind:this={image}
  loading={view.loading}
  decoding={view.decoding}
  fetchpriority={view.fetchPriority}
  sizes={view.sizes}
  srcset={view.srcSet}
  src={view.src}
  {alt}
  width={view.width}
  height={view.height}
  class={className}
  data-cl-widget="image"
  data-cl-loaded={loaded ? "" : undefined}
  style={combinedStyle}
  onload={(event) => {
    loaded = true;
    userOnLoad?.(event);
  }}
/>
