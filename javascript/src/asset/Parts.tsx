"use client";

// The asset's state and its parts, for the finished component and for a layout of the app's own.
import {
  type CSSProperties,
  type HTMLAttributes,
  type SyntheticEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { AssetAvailability } from "../client/CalmLensTypes";
import { ImageElement, PlayerElement, useIsomorphicLayoutEffect } from "../media/ReactParts";
import {
  AssetSession,
  type AssetSessionState,
  type AssetView,
  assetAlt,
  getAssetAspectRatio,
  getAssetImageView,
  getAssetView,
  getAssetViewKey,
  getShownAvailability,
  INSTANT_LOAD_MS,
  isImageReady,
} from "../ui/Asset";
import {
  AssetViewerMount,
  getMountedViewerOptions,
  isMountedViewerKind,
} from "../ui/AssetViewerMount";
import { widgetButtons } from "../ui/Button";
import { mergeClassNames } from "../ui/ClassNames";
import { renderFileIconSvg } from "../ui/FileIcons";
import { mergeIcons } from "../ui/Icons";
import { resolveLocaleMessages } from "../ui/Locale";
import { formatMessage, resolveMessages } from "../ui/Messages";
import { drawPart, type Part } from "../ui/NativePieces";
import { ASSET_FILE_ICON_SIZE, type AssetProps } from "../ui/Props";
import { useCalmLensContext } from "../ui/ReactContext";
import { Icon } from "../ui/ReactIcon";
import { lookAttributes, usePartClasses } from "../ui/ReactLook";
import { renderViewerPreview } from "../ui/ServerPreview";
import { StyledWaveform } from "../waveform/Styled";

/** Says there are none to read, rather than none yet. */
const NO_PEAKS: readonly number[] = [];

type LoadState = "loading" | "loaded" | "error";

interface Load {
  key: string;
  state: LoadState;
  instant: boolean;
  error?: Error;
}

/** An asset, and how far what it shows has loaded. */
export const useAsset = ({
  src,
  display,
  viewerClaims: viewerClaimsProp,
  info,
  image,
  video,
  document: documentOptions,
  spreadsheet,
  onExpired,
  alt: altProp,
  fit,
  aspectRatio,
  lazy = true,
  fetchPriority,
  messages: overridesProp,
  locale: localeProp,
  classNames: classNamesProp,
  className,
  icons: iconsProp,
  onLoad,
  onError,
  onAvailabilityChange,
  onAgeConfirmRequest: confirm,
  onPlay,
  onEnded,
  onTimeUpdate,
  ...attributes
}: AssetProps & Omit<HTMLAttributes<HTMLElement>, keyof AssetProps>) => {
  const ctx = useCalmLensContext();
  const viewerClaims =
    ctx?.viewerClaims || viewerClaimsProp
      ? { ...ctx?.viewerClaims, ...viewerClaimsProp }
      : undefined;
  const overrides =
    ctx?.messages || overridesProp ? { ...ctx?.messages, ...overridesProp } : undefined;
  const icons = mergeIcons(ctx?.icons, iconsProp);
  const locale = localeProp ?? ctx?.locale;
  const classNames = mergeClassNames(ctx?.classNames, classNamesProp);
  const root = useRef<HTMLElement>(null);
  usePartClasses(root, classNames);
  const options = {
    src,
    display,
    viewerClaims,
    info,
    image,
    video,
    document: documentOptions,
    spreadsheet,
    onExpired,
    alt: altProp,
    icons,
    locale,
  };
  const messages = useMemo(
    () => resolveMessages(resolveLocaleMessages("uploader", locale, overrides)),
    [overrides, locale],
  );
  const [, setVersion] = useState(0);
  const [session] = useState(() => new AssetSession(() => setVersion((count) => count + 1)));
  const callbacks = useRef({ onLoad, onError, onAvailabilityChange, onExpired });
  useIsomorphicLayoutEffect(() => {
    callbacks.current = { onLoad, onError, onAvailabilityChange, onExpired };
  });
  const state = session.update(options);
  // The caller's alt, or the asset's own once its info arrives.
  const alt = assetAlt(altProp, state.info);
  const view = getAssetView(options, state);
  const loadKey = getAssetViewKey(view);
  const [load, setLoad] = useState<Load>({ key: loadKey, state: "loading", instant: false });
  const current: Load =
    load.key === loadKey ? load : { key: loadKey, state: "loading", instant: false };
  const media = useRef<HTMLMediaElement>(null);

  // The info is read once mounted, never during server rendering.
  useEffect(() => session.load());
  useEffect(() => () => session.stop(), [session]);
  useEffect(() => {
    if (current.state === "loaded") callbacks.current.onLoad?.();
    if (current.state === "error") {
      callbacks.current.onError?.(
        current.error ?? state.error ?? new Error("Failed to load asset"),
      );
    }
  }, [current.key, current.state]);
  // What was shown of an available asset failed to load: a load error.
  useEffect(() => {
    if (state.failed) callbacks.current.onError?.(state.error ?? new Error("Failed to load asset"));
  }, [state.failed]);
  const availability = getShownAvailability(view, state);
  const emittedAvailability = useRef<AssetAvailability | undefined>(undefined);
  useEffect(() => {
    if (availability && availability !== emittedAvailability.current) {
      emittedAvailability.current = availability;
      callbacks.current.onAvailabilityChange?.(availability);
    }
  }, [availability]);

  const actions = useMemo(
    () => ({
      refresh: () => session.refresh(),
      play: () => media.current?.play(),
      pause: () => media.current?.pause(),
    }),
    [session],
  );
  return {
    root,
    attributes: { ...attributes, ...lookAttributes(className, classNames, locale) },
    actions,
    asset: {
      src,
      image,
      video,
      lazy,
      fetchPriority,
      fit,
      aspectRatio,
      viewerClaims,
      overrides,
      icons,
      options,
      messages,
      session,
      callbacks,
      state,
      alt,
      view,
      loadKey,
      current,
      setLoad,
      media,
      availability,
      confirm,
      onPlay,
      onEnded,
      onTimeUpdate,
    },
  };
};

export type Asset = ReturnType<typeof useAsset>["asset"];

/** The content for each kind of view, behind its placeholder while that shows. */
const AssetContent = ({
  src,
  image,
  video,
  lazy,
  fetchPriority,
  viewerClaims,
  overrides,
  icons,
  options,
  messages,
  session,
  callbacks,
  state,
  alt,
  view,
  loadKey,
  current,
  setLoad,
  media,
  onPlay,
  onEnded,
  onTimeUpdate,
}: Asset) => {
  const [viewers] = useState(() => new AssetViewerMount());
  const [mounted, setMounted] = useState(false);
  const imageRef = useRef<HTMLImageElement>(null);
  const loadStartedAt = useRef(0);
  const viewerRoot = useRef<HTMLDivElement>(null);

  useIsomorphicLayoutEffect(() => {
    session.adoptFailedImage(imageRef.current);
    if (session.adoptFailedMedia(media.current)) return;
    if (session.adoptLoadedMedia(media.current)) {
      setLoad({ key: loadKey, state: "loaded", instant: false });
    }
  }, []);
  useEffect(() => setMounted(true), []);
  // An image already in the browser's memory cache (or loaded before hydration) shows immediately
  // before first paint, without fading in.
  useIsomorphicLayoutEffect(() => {
    loadStartedAt.current = performance.now();
    if (!state.waiting && isImageReady(imageRef.current)) {
      setLoad({ key: loadKey, state: "loaded", instant: true });
    }
  }, [loadKey]);

  const viewerKind = isMountedViewerKind(view.kind) && mounted ? view.kind : undefined;
  // Every render: the viewer loads again only when what it shows changed.
  useEffect(() => {
    viewers.update(
      viewerRoot.current,
      viewerKind,
      getMountedViewerOptions(options, session, viewerKind),
      (viewerState, error) => {
        if (viewerState === "loaded") session.loaded();
        if (viewerState !== "loading")
          setLoad({ key: loadKey, state: viewerState, instant: false, error });
      },
    );
  });
  useEffect(() => () => viewers.destroy(), [viewers]);

  const placeholderUrl =
    "placeholderUrl" in view &&
    (view.kind === "age-restricted" ||
      view.kind === "pending" ||
      (current.state !== "error" && !(current.state === "loaded" && current.instant)))
      ? view.placeholderUrl
      : undefined;
  const failedAt = (element: HTMLMediaElement) => ({
    position: element.currentTime || 0,
    playing: !element.paused && !element.ended,
  });
  const playerEvents = {
    onLoadedMetadata: (event: SyntheticEvent<HTMLMediaElement>) => {
      session.mediaLoaded(event.currentTarget);
      setLoad({ key: loadKey, state: "loaded", instant: false });
    },
    onError: ({ currentTarget: element }: SyntheticEvent<HTMLMediaElement>) =>
      session.mediaFailed(
        failedAt(element),
        new Error(element.error?.message || "Failed to load media"),
      ),
    onRefused: (element: HTMLMediaElement) => {
      if (!callbacks.current.onExpired) return false;
      session.mediaFailed(
        failedAt(element),
        new Error(element.error?.message || "Failed to load media stream"),
      );
      return true;
    },
    onPlay,
    onEnded,
    onTimeUpdate: (event: SyntheticEvent<HTMLMediaElement>) => {
      onTimeUpdate?.(event.currentTarget.currentTime);
    },
  };
  const imageElement = (shown: Extract<typeof view, { kind: "image" | "website" }>) => (
    <ImageElement
      key={loadKey}
      ref={imageRef}
      data-cl-part="asset-content"
      view={getAssetImageView(shown, { viewerClaims, image, lazy, fetchPriority }, state)}
      waits={state.waiting}
      alt={alt}
      onLoad={() => {
        session.loaded();
        setLoad((prev) =>
          prev.key === loadKey && prev.state === "loaded"
            ? prev
            : {
                key: loadKey,
                state: "loaded",
                instant: performance.now() - loadStartedAt.current < INSTANT_LOAD_MS,
              },
        );
      }}
      // While it waits, only `onRefused` says that it won't come
      onError={() => {
        if (!state.waiting) session.failed(new Error("Failed to load image"));
      }}
      onRefused={() => session.failed(new Error("Failed to load image"))}
    />
  );

  return (
    <>
      {placeholderUrl && (
        <img data-cl-part="asset-placeholder" src={placeholderUrl} alt="" aria-hidden="true" />
      )}
      {view.kind === "image" && imageElement(view)}
      {view.kind === "website" && (
        <>
          {view.link && (
            <div data-cl-part="asset-bar">
              <a
                {...widgetButtons.website}
                href={view.link}
                target="_blank"
                rel="noopener noreferrer nofollow"
              >
                {formatMessage(messages.openWebsite, {
                  host: new URL(view.link).host,
                })}
              </a>
            </div>
          )}
          <section
            data-cl-part="asset-scroll"
            aria-label={
              alt ||
              (view.link
                ? new URL(view.link).host
                : state.info?.name ||
                  messages.openWebsite.replace(/\{host\}/g, "").trim() ||
                  undefined)
            }
            // biome-ignore lint/a11y/noNoninteractiveTabindex: the screenshot scrolls, so keyboards must reach it
            tabIndex={0}
          >
            {imageElement(view)}
          </section>
        </>
      )}
      {view.kind === "audio" && (
        <StyledWaveform
          media={media}
          // For its preview still, when it has one
          src={view.waveformUrl && src}
          peaks={view.peaks ?? NO_PEAKS}
          duration={state.info?.content?.durationSeconds ?? undefined}
          viewerClaims={viewerClaims}
          messages={overrides}
          locale={options.locale}
          icons={icons}
          label={alt || undefined}
          trackOnly={video?.controls === false}
          theme={null}
          unstyled
        />
      )}
      {(view.kind === "video" || view.kind === "audio") && (
        <PlayerElement
          key={view.kind}
          ref={media}
          data-cl-part="asset-content"
          view={view}
          captionsLabel={messages.captions}
          controls={view.kind === "video" && (video?.controls ?? true)}
          autoPlay={video?.autoPlay}
          muted={video?.muted}
          loop={video?.loop}
          aria-label={alt || undefined}
          {...playerEvents}
        />
      )}
      {view.kind === "document" && !viewerKind && (
        <>
          {view.still && (
            <img data-cl-part="asset-content" src={view.still} alt={alt} decoding="async" />
          )}
          <a {...widgetButtons.document} href={view.src} target="_blank" rel="noopener noreferrer">
            {messages.openDocument}
          </a>
        </>
      )}
      {!mounted && (view.kind === "text" || view.kind === "spreadsheet") && (
        <div
          data-cl-part="asset-viewer"
          dangerouslySetInnerHTML={{
            __html: renderViewerPreview(view.kind, getMountedViewerOptions(options, session)),
          }}
        />
      )}
      {/* The viewer owns this element's children; React renders none. */}
      {viewerKind && <div ref={viewerRoot} data-cl-part="asset-viewer" />}
      {view.kind === "file" && (
        <span
          data-cl-part="asset-file"
          role="img"
          aria-label={alt || undefined}
          aria-hidden={alt ? undefined : "true"}
          dangerouslySetInnerHTML={{
            __html: renderFileIconSvg(
              { family: view.icon, extension: "" },
              ASSET_FILE_ICON_SIZE,
              icons,
            ),
          }}
        />
      )}
    </>
  );
};

/** The box the content is in, with its size and how far it has loaded. */
export const content = (asset: Asset) => {
  const { view, current, state, aspectRatio, fit } = asset;
  const ratio = getAssetAspectRatio(view, state.info, aspectRatio);
  return {
    attributes: {
      "data-cl-part": "asset",
      "data-cl-kind": view.kind,
      "data-cl-state": current.state,
      "data-cl-instant": current.instant ? "" : undefined,
      "data-cl-sized": ratio ? "" : undefined,
      "aria-busy": view.kind === "pending" ? true : undefined,
      style: {
        aspectRatio: ratio,
        "--calmlens-average-color": state.info?.content?.preview?.averageColor ?? undefined,
        "--calmlens-fit": fit,
      } as CSSProperties,
    },
    children: <AssetContent {...asset} />,
  };
};

/** Asks for the viewer's age, when the app has a way to. */
export const reveal = ({ view, messages, confirm }: Asset): Part | undefined =>
  view.kind === "age-restricted" && confirm
    ? {
        attributes: { ...widgetButtons.reveal, onClick: confirm },
        children: messages.reveal,
      }
    : undefined;

export const ageGate = (asset: Asset): Part | undefined =>
  asset.view.kind === "age-restricted"
    ? {
        attributes: { "data-cl-part": "asset-notice" },
        children: (
          <>
            <strong>{asset.messages.sensitiveTitle}</strong>
            <p>{asset.messages.sensitiveBody}</p>
            {drawPart("button", reveal(asset))}
          </>
        ),
      }
    : undefined;

export const unavailable = ({ view, messages, icons }: Asset): Part | undefined =>
  view.kind === "unavailable"
    ? {
        attributes: { "data-cl-part": "asset-notice" },
        children: (
          <p>
            <Icon icons={icons} name="unavailable" />
            <span data-cl-part="asset-label">{messages.unavailable}</span>
          </p>
        ),
      }
    : undefined;

/** What an app's own layout can show, besides the pieces. */
export interface AssetWidgetState {
  /** What it shows: its kind, and the URLs and sizes for that kind. */
  view: AssetView;
  /** How far what it shows has loaded. */
  status: LoadState;
  /** The asset's display info, once it's known. */
  info?: AssetSessionState["info"];
  availability?: AssetAvailability;
  /** Yours, or the asset's own. */
  alt: string;
  /** Why it couldn't be shown. */
  error?: Error;
}
