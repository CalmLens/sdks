<script lang="ts">
  // A responsive image for an asset URL: `srcset` at several widths, lazy loading and a blurred
  // placeholder while it loads. Other attributes go to the `<img>`.
  import {
    getImageView,
    IMAGE_PLACEHOLDER_PROPERTY,
    type ImageOptions,
    placeholderCssValue,
  } from "../ui.js";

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
    ...attributes
  }: ImageOptions & { class?: string; [attribute: string]: unknown } = $props();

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
      viewerClaims,
    }),
  );
  let image: HTMLImageElement | undefined = $state();
  let loaded = $state(false);

  $effect(() => {
    // A new image loads afresh; one already loaded (from the cache) shows at once.
    void view.src;
    loaded = Boolean(image?.complete && image.naturalWidth > 0);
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
  class={className ? `calmlens-image ${className}` : "calmlens-image"}
  data-loaded={loaded ? "" : undefined}
  style={view.placeholderUrl
    ? `${IMAGE_PLACEHOLDER_PROPERTY}: ${placeholderCssValue(view.placeholderUrl)}`
    : undefined}
  onload={() => (loaded = true)}
/>
