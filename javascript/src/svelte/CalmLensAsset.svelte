<script lang="ts">
  import { onMount, type Snippet, untrack } from "svelte";
  import { renderFileIconSvg } from "../file-icons.js";
  import {
    ASSET_FILE_ICON_SIZE,
    type AssetProps,
    AssetSession,
    type AssetView,
    AssetViewerMount,
    assetAlt,
    formatMessage,
    getAssetAspectRatio,
    getAssetView,
    getAssetViewKey,
    getMountedViewerOptions,
    getPeakHeights,
    getPlayedPercent,
    INSTANT_LOAD_MS,
    isImageReady,
    isMountedViewerKind,
    MediaStreamPlayer,
    mergeIcons,
    resolveMessages,
    widgetButtons,
  } from "../ui/media.js";
  import { renderViewerPreview } from "../ui/ServerPreview.js";
  import { getCalmLensContext } from "./context.js";
  import Icon from "./Icon.svelte";

  let {
    src,
    display,
    viewerClaims,
    info,
    image: imageOptions,
    video: videoOptions,
    document: documentOptions,
    spreadsheet,
    onExpired,
    alt: altProp,
    fit,
    aspectRatio,
    lazy = true,
    fetchPriority,
    messages: overrides,
    icons,
    onLoad,
    onError,
    onAvailabilityChange,
    onAgeConfirmRequest,
    onPlay,
    onEnded,
    onTimeUpdate,
    renderUnavailable,
    renderAgeGate,
    class: className,
    style: styleAttr,
    ...rest
  }: AssetProps & {
    renderUnavailable?: Snippet;
    renderAgeGate?: Snippet<[{ placeholderUrl?: string; confirm?: () => void }]>;
    class?: string;
    style?: string;
    [attribute: string]: unknown;
  } = $props();

  const provided = getCalmLensContext();
  const effectiveClaims = $derived(
    provided?.viewerClaims || viewerClaims
      ? { ...provided?.viewerClaims, ...viewerClaims }
      : undefined,
  );
  const effectiveMessages = $derived(
    provided?.messages || overrides ? { ...provided?.messages, ...overrides } : undefined,
  );
  const effectiveIcons = $derived(mergeIcons(provided?.icons, icons));

  const messages = $derived(resolveMessages(effectiveMessages));
  const options = $derived({
    src,
    display,
    viewerClaims: effectiveClaims,
    info,
    image: imageOptions,
    video: videoOptions,
    document: documentOptions,
    spreadsheet,
    onExpired,
    alt: altProp,
    icons: effectiveIcons,
  });
  let version = $state(0);
  const session = new AssetSession(() => {
    version++;
  });
  const sessionState = $derived.by(() => {
    void version;
    return session.update(options);
  });
  // The caller's alt, or the asset's own once its info arrives.
  const alt = $derived(assetAlt(altProp, sessionState.info));
  const view: AssetView = $derived(getAssetView(options, sessionState));
  const websiteLabel = $derived(
    view.kind === "website"
      ? alt ||
          (view.link
            ? new URL(view.link).host
            : sessionState.info?.name ||
              messages.openWebsite.replace(/\{host\}/g, "").trim() ||
              undefined)
      : undefined,
  );
  const loadKey = $derived(getAssetViewKey(view));
  const ratio = $derived(getAssetAspectRatio(view, sessionState.info, aspectRatio));
  let load: "loading" | "loaded" | "error" = $state("loading");
  let loadError: Error | undefined = $state();
  let instant = $state(false);
  let loadStartedAt = 0;
  let played = $state(0);
  let mounted = $state(false);
  let image: HTMLImageElement | undefined = $state();
  let media: HTMLMediaElement | undefined = $state();
  let viewerRoot: HTMLElement | undefined = $state();
  const failedAt = (element: HTMLMediaElement) => ({
    position: element.currentTime || 0,
    playing: !element.paused && !element.ended,
  });
  const streams = new MediaStreamPlayer((element) => {
    if (!onExpired) return false;
    session.mediaFailed(
      failedAt(element),
      new Error(element.error?.message || "Failed to load media stream"),
    );
    return true;
  });
  const viewers = new AssetViewerMount();
  // The info is read once mounted, never during server rendering.
  $effect(() => {
    void sessionState;
    if (mounted) untrack(() => session.load());
  });
  // A video or audio stream plays through its element, so it starts after the render.
  $effect(() => {
    const currentView = view;
    const element = media;
    untrack(() => streams.update(element, currentView));
  });
  $effect(() => {
    void sessionState;
    const rootEl = viewerRoot;
    const viewerKind = isMountedViewerKind(view.kind) ? view.kind : undefined;
    const viewerOptions = getMountedViewerOptions(options, session, viewerKind);
    untrack(() =>
      viewers.update(rootEl, viewerKind, viewerOptions, (viewerState, error) => {
        if (viewerState === "loaded") session.loaded();
        if (viewerState !== "loading") {
          loadError = error;
          load = viewerState;
        }
      }),
    );
  });
  onMount(() => {
    mounted = true;
    session.adoptFailedImage(image);
    if (!session.adoptFailedMedia(media) && session.adoptLoadedMedia(media)) load = "loaded";
    return () => {
      streams.stop();
      viewers.destroy();
    };
  });
  $effect.pre(() => {
    void loadKey;
    load = "loading";
    loadError = undefined;
    instant = false;
    played = 0;
  });
  $effect(() => {
    void loadKey;
    const currentImage = image;
    if (!currentImage) return;
    loadStartedAt = performance.now();
    // An image that loaded before hydration or from the browser cache shows without fading.
    if (isImageReady(currentImage)) {
      instant = true;
      load = "loaded";
    }
  });
  $effect(() => {
    if (load === "loaded") untrack(() => onLoad?.());
    if (load === "error")
      untrack(() =>
        onError?.(loadError ?? sessionState.error ?? new Error("Failed to load asset")),
      );
  });
  // What was shown of an available asset failed to load: a load error.
  $effect(() => {
    if (sessionState.failed)
      untrack(() => onError?.(sessionState.error ?? new Error("Failed to load asset")));
  });
  const availability = $derived(
    view.kind === "unavailable"
      ? "unavailable"
      : view.kind === "age-restricted"
        ? "age-restricted"
        : view.kind === "pending"
          ? undefined
          : "available",
  );
  let emittedAvailability: AssetAvailability | undefined;
  $effect(() => {
    if (availability && availability !== emittedAvailability) {
      emittedAvailability = availability;
      untrack(() => onAvailabilityChange?.(availability));
    }
  });

  export function refresh() {
    return session.refresh();
  }
  export function play() {
    return media?.play();
  }
  export function pause() {
    media?.pause();
  }

  const onMediaError = (event: Event) => {
    const element = event.currentTarget as HTMLMediaElement;
    if (!streams.recover(element)) {
      session.mediaFailed(
        failedAt(element),
        new Error(element.error?.message || "Failed to load media"),
      );
    }
  };
  const onLoadedMetadata = (event: Event) => {
    session.mediaLoaded(event.currentTarget as HTMLMediaElement);
    load = "loaded";
  };
  const onMediaTime = (event: Event) => {
    const element = event.currentTarget as HTMLMediaElement;
    played = getPlayedPercent(element);
    onTimeUpdate?.(element.currentTime);
  };
  const onImageLoad = () => {
    session.loaded();
    if (load === "loaded") return;
    instant = performance.now() - loadStartedAt < INSTANT_LOAD_MS;
    load = "loaded";
  };
  const placeholderUrl = $derived(
    "placeholderUrl" in view &&
      (view.kind === "age-restricted" ||
        view.kind === "pending" ||
        (load !== "error" && !(load === "loaded" && instant)))
      ? view.placeholderUrl
      : undefined,
  );
  const heights = $derived(view.kind === "audio" && view.peaks ? getPeakHeights(view.peaks) : []);
  const viewerShown = $derived(isMountedViewerKind(view.kind) && mounted);
  const controls = $derived(videoOptions?.controls ?? true);
</script>

{#snippet still(shown: Extract<AssetView, { kind: "image" | "website" }>)}
  {#key loadKey}
    <img
      bind:this={image}
      data-cl-part="asset-content"
      src={shown.src}
      srcset={shown.srcSet}
      sizes={shown.srcSet ? (imageOptions?.sizes ?? (lazy ? "auto, 100vw" : "100vw")) : undefined}
      {alt}
      width={shown.width}
      height={shown.height}
      loading={lazy ? "lazy" : undefined}
      decoding="async"
      fetchpriority={fetchPriority}
      onload={onImageLoad}
      onerror={() => session.failed(new Error("Failed to load image"))}
    />
  {/key}
{/snippet}

<figure
  {...rest}
  class={className}
  style={styleAttr}
  data-cl-widget="asset"
  data-cl-kind={view.kind}
  data-cl-state={load}
  data-cl-instant={instant ? "" : undefined}
  data-cl-sized={ratio ? "" : undefined}
  aria-busy={view.kind === "pending" ? "true" : undefined}
  style:aspect-ratio={ratio}
  style:--calmlens-average-color={sessionState.info?.content?.preview?.averageColor ?? undefined}
  style:--calmlens-fit={fit}
>
  {#if placeholderUrl}
    <img data-cl-part="asset-placeholder" src={placeholderUrl} alt="" aria-hidden="true" />
  {/if}
  {#if view.kind === "image"}
    {@render still(view)}
  {:else if view.kind === "website"}
    {#if view.link}
      <div data-cl-part="asset-bar">
        <a {...widgetButtons.website} href={view.link} target="_blank" rel="noopener noreferrer nofollow"
          >{formatMessage(messages.openWebsite, { host: new URL(view.link).host })}</a
        >
      </div>
    {/if}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <!-- biome-ignore lint/a11y/noNoninteractiveTabindex: the screenshot scrolls, so keyboards must reach it -->
    <section data-cl-part="asset-scroll" aria-label={websiteLabel} tabindex="0">{@render still(view)}</section>
  {:else if view.kind === "video"}
    <!-- svelte-ignore a11y_media_has_caption -->
    <video
      bind:this={media}
      data-cl-part="asset-content"
      src={view.stream ? undefined : view.src}
      poster={view.poster}
      {controls}
      autoplay={videoOptions?.autoPlay}
      muted={videoOptions?.muted}
      loop={videoOptions?.loop}
      playsinline
      preload="metadata"
      crossorigin={view.captions ? "anonymous" : undefined}
      aria-label={alt || undefined}
      onloadedmetadata={onLoadedMetadata}
      onerror={onMediaError}
      onplay={() => onPlay?.()}
      onended={() => onEnded?.()}
      ontimeupdate={onMediaTime}
    >
      {#if view.captions}
        <track
          kind="captions"
          src={view.captions.src}
          srclang={view.captions.language}
          label={messages.captions}
          default
        />
      {/if}
    </video>
  {:else if view.kind === "audio"}
    {#if view.waveformUrl || view.peaks}
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <!-- biome-ignore lint/a11y/noStaticElementInteractions: pointer seek convenience on decorative waveform; native audio controls provide keyboard seek -->
      <div
        data-cl-part="asset-waveform"
        onclick={(event) => {
          if (!media || !Number.isFinite(media.duration) || media.duration <= 0) return;
          const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
          if (rect.width <= 0) return;
          const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
          media.currentTime = ratio * media.duration;
        }}
      >
        {#if view.waveformUrl}
          <img data-cl-part="asset-wave" src={view.waveformUrl} alt="" aria-hidden="true" />
        {/if}
        {#if view.peaks}
          <!-- Decorative: the audio element's own controls report its progress. -->
          <div
            data-cl-part="asset-progress"
            aria-hidden="true"
            style:--calmlens-played={`${played}%`}
          >
            <div data-cl-part="asset-peaks">
              {#each heights as height}<span style:height={`${height}%`}></span>{/each}
            </div>
            <div data-cl-part="asset-peaks" data-cl-played="">
              {#each heights as height}<span style:height={`${height}%`}></span>{/each}
            </div>
          </div>
        {/if}
      </div>
    {/if}
    <!-- biome-ignore lint/a11y/useMediaCaption: captions track added when the asset has one -->
    <audio
      bind:this={media}
      data-cl-part="asset-content"
      src={view.stream ? undefined : view.src}
      {controls}
      autoplay={videoOptions?.autoPlay}
      muted={videoOptions?.muted}
      loop={videoOptions?.loop}
      preload="metadata"
      crossorigin={view.captions ? "anonymous" : undefined}
      aria-label={alt || undefined}
      onloadedmetadata={onLoadedMetadata}
      onerror={onMediaError}
      onplay={() => onPlay?.()}
      onended={() => onEnded?.()}
      ontimeupdate={onMediaTime}
    >
      {#if view.captions}
        <track
          kind="captions"
          src={view.captions.src}
          srclang={view.captions.language}
          label={messages.captions}
          default
        />
      {/if}
    </audio>
  {:else if viewerShown}
    <!-- The viewer owns this element's children; Svelte renders none. -->
    <div bind:this={viewerRoot} data-cl-part="asset-viewer"></div>
  {:else if view.kind === "text" || view.kind === "spreadsheet"}
    <div data-cl-part="asset-viewer">{@html renderViewerPreview(view.kind, getMountedViewerOptions(options, session))}</div>
  {:else if view.kind === "document"}
    {#if view.still}
      <img data-cl-part="asset-content" src={view.still} {alt} decoding="async" />
    {/if}
    <a {...widgetButtons.document} href={view.src} target="_blank" rel="noopener noreferrer"
      >{messages.openDocument}</a
    >
  {:else if view.kind === "file"}
    <span
      data-cl-part="asset-file"
      role="img"
      aria-label={alt || undefined}
      aria-hidden={alt ? undefined : "true"}
    >{@html renderFileIconSvg({ family: view.icon, extension: "" }, ASSET_FILE_ICON_SIZE, icons)}</span>
  {:else if view.kind === "age-restricted"}
    {#if renderAgeGate}
      {@render renderAgeGate({ placeholderUrl: view.placeholderUrl, confirm: onAgeConfirmRequest })}
    {:else}
      <figcaption data-cl-part="asset-notice">
        <strong>{messages.sensitiveTitle}</strong>
        <p>{messages.sensitiveBody}</p>
        {#if onAgeConfirmRequest}
          <button {...widgetButtons.reveal} type="button" onclick={onAgeConfirmRequest}>{messages.reveal}</button>
        {/if}
      </figcaption>
    {/if}
  {:else if view.kind === "unavailable"}
    {#if renderUnavailable}
      {@render renderUnavailable()}
    {:else}
      <figcaption data-cl-part="asset-notice">
        <p><Icon {icons} name="unavailable" /><span data-cl-part="asset-label">{messages.unavailable}</span></p>
      </figcaption>
    {/if}
  {/if}
</figure>
