<script lang="ts">
  // A responsive image for an asset URL: `srcset` at several widths, lazy loading and a blurred
  // placeholder while it loads. Other attributes go to the `<img>`.
  import { onMount } from "svelte";
  import {
    getImageView,
    IMAGE_PLACEHOLDER_PROPERTY,
    type ImageOptions,
    placeholderCssValue,
  } from "../ui/Image.js";
  import { getCalmLensContext } from "./context.js";
  import ImageElement from "./ImageElement.svelte";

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
    onExpired,
    class: className,
    style: styleAttr,
    onload: userOnLoad,
    onerror: userOnError,
    ...attributes
  }: ImageOptions & {
    onExpired?: () => void | string | Promise<string>;
    class?: string;
    style?: string;
    onload?: (event: Event) => void;
    onerror?: (event: Event) => void;
    [attribute: string]: unknown;
  } = $props();

  const provided = getCalmLensContext();
  let refreshed: { forSrc: string; src: string } | undefined = $state();
  const activeSrc = $derived(refreshed?.forSrc === src ? refreshed.src : src);
  let attemptedSrc: string | null = null;
  let mounted = true;
  onMount(() => {
    mounted = true;
    return () => {
      mounted = false;
    };
  });
  $effect(() => {
    void src;
    attemptedSrc = null;
  });

  const effectiveClaims = $derived(
    provided?.viewerClaims || viewerClaims
      ? { ...provided?.viewerClaims, ...viewerClaims }
      : undefined,
  );

  const view = $derived(
    getImageView({
      src: activeSrc,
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
</script>

<ImageElement
  {...attributes}
  {view}
  {alt}
  class={className}
  data-cl-widget="image"
  style={combinedStyle}
  onload={userOnLoad}
  onerror={(event) => {
    if (onExpired && attemptedSrc !== view.src) {
      attemptedSrc = view.src;
      try {
        const result = onExpired();
        if (result && typeof (result as PromiseLike<unknown>).then === "function") {
          void Promise.resolve(result).then(
            (next) => {
              if (!mounted) return;
              if (typeof next === "string" && next) {
                refreshed = { forSrc: src, src: next };
              } else {
                userOnError?.(event);
              }
            },
            () => {
              if (mounted) userOnError?.(event);
            },
          );
          return;
        }
        if (typeof result === "string" && result) {
          refreshed = { forSrc: src, src: result };
          return;
        }
      } catch {
        // Fall through to userOnError below.
      }
    }
    userOnError?.(event);
  }}
/>
