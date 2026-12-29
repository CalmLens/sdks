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
    getAssetImageView,
    getAssetView,
    getAssetViewKey,
    getMountedViewerOptions,
    getShownAvailability,
    INSTANT_LOAD_MS,
    isImageReady,
    isMountedViewerKind,
    localeCode,
    localeDirection,
    mergeClassNames,
    mergeIcons,
    resolveLocaleMessages,
    resolveMessages,
    syncClassNames,
    widgetButtons,
  } from "../ui/media.js";
  import { renderViewerPreview } from "../ui/viewers/index.js";
  import CalmLensWaveform from "./CalmLensWaveform.svelte";
  import { getCalmLensContext } from "./context.js";
  import Icon from "./Icon.svelte";
  import ImageElement from "./ImageElement.svelte";
  import PlayerElement from "./PlayerElement.svelte";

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
    locale: ownLocale,
    classNames: ownClassNames,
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

  const locale = $derived(ownLocale ?? provided?.locale);
  const classNames = $derived(mergeClassNames(provided?.classNames, ownClassNames));
  const messages = $derived(
    resolveMessages(resolveLocaleMessages("uploader", locale, effectiveMessages)),
  );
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
    locale,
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
  let mounted = $state(false);
  let image: HTMLImageElement | undefined = $state();
  let media: HTMLMediaElement | undefined = $state();
  let viewerRoot: HTMLElement | undefined = $state();
  const failedAt = (element: HTMLMediaElement) => ({
    position: element.currentTime || 0,
    playing: !element.paused && !element.ended,
  });
  const recoverStream = (element: HTMLMediaElement) => {
    if (!onExpired) return false;
    session.mediaFailed(
      failedAt(element),
      new Error(element.error?.message || "Failed to load media stream"),
    );
    return true;
  };
  const viewers = new AssetViewerMount();
  // The info is read once mounted, never during server rendering.
  $effect(() => {
    void sessionState;
    if (mounted) untrack(() => session.load());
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
      session.stop();
      viewers.destroy();
    };
  });
  $effect.pre(() => {
    void loadKey;
    load = "loading";
    loadError = undefined;
    instant = false;
  });
  $effect(() => {
    void loadKey;
    const currentImage = image;
    if (!currentImage) return;
    loadStartedAt = performance.now();
    // An image that loaded before hydration or from the browser cache shows without fading.
    if (!untrack(() => sessionState.waiting) && isImageReady(currentImage)) {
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
  const availability = $derived(getShownAvailability(view, sessionState));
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
    session.mediaFailed(
      failedAt(element),
      new Error(element.error?.message || "Failed to load media"),
    );
  };
  const onLoadedMetadata = (event: Event) => {
    session.mediaLoaded(event.currentTarget as HTMLMediaElement);
    load = "loaded";
  };
  const onMediaTime = (event: Event) => {
    const element = event.currentTarget as HTMLMediaElement;
    onTimeUpdate?.(element.currentTime);
  };
  const onImageLoad = () => {
    session.loaded();
    if (load === "loaded") return;
    instant = performance.now() - loadStartedAt < INSTANT_LOAD_MS;
    load = "loaded";
  };
  const onImageError = () => session.failed(new Error("Failed to load image"));
  const placeholderUrl = $derived(
    "placeholderUrl" in view &&
      (view.kind === "age-restricted" ||
        view.kind === "pending" ||
        (load !== "error" && !(load === "loaded" && instant)))
      ? view.placeholderUrl
      : undefined,
  );
  const viewerShown = $derived(isMountedViewerKind(view.kind) && mounted);
  const controls = $derived(videoOptions?.controls ?? true);
  let figure: HTMLElement | undefined = $state();
  // Svelte draws the parts, so their classes go on again as those change.
  $effect(() => {
    void [view, load, placeholderUrl, viewerShown];
    syncClassNames(figure, classNames);
  });
</script>

{#snippet still(shown: Extract<AssetView, { kind: "image" | "website" }>)}
  {#key loadKey}
    <ImageElement
      bind:image
      data-cl-part="asset-content"
      view={getAssetImageView(shown, { ...options, lazy, fetchPriority }, sessionState)}
      waits={sessionState.waiting}
      {alt}
      onload={onImageLoad}
      onerror={() => {
        // While it waits, only `onRefused` says that it won't come
        if (!sessionState.waiting) onImageError();
      }}
      onRefused={onImageError}
    />
  {/key}
{/snippet}

<figure
  {...rest}
  bind:this={figure}
  class={[className, classNames?.root].filter(Boolean).join(" ") || undefined}
  style={styleAttr}
  lang={localeCode(locale) ?? (rest.lang as string | undefined)}
  dir={localeDirection(locale) ?? (rest.dir as "ltr" | "rtl" | "auto" | undefined)}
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
  {:else if view.kind === "video" || view.kind === "audio"}
    {#if view.kind === "audio"}
      <CalmLensWaveform
        {media}
        src={view.waveformUrl && src}
        peaks={view.peaks ?? []}
        duration={sessionState.info?.content?.durationSeconds ?? undefined}
        viewerClaims={options.viewerClaims}
        {messages}
        {locale}
        icons={options.icons}
        label={alt || undefined}
        trackOnly={!controls}
        theme={null}
      />
    {/if}
    <PlayerElement
      bind:media
      data-cl-part="asset-content"
      {view}
      captionsLabel={messages.captions}
      onRefused={recoverStream}
      controls={controls && view.kind === "video"}
      autoplay={videoOptions?.autoPlay}
      muted={videoOptions?.muted}
      loop={videoOptions?.loop}
      aria-label={alt || undefined}
      onloadedmetadata={onLoadedMetadata}
      onerror={onMediaError}
      onplay={() => onPlay?.()}
      onended={() => onEnded?.()}
      ontimeupdate={onMediaTime}
    />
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
