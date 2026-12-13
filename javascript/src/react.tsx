"use client";

// React components for uploads and assets: `CalmLensUploader`, `CalmLensAsset` and the
// `useCalmLensUpload` hook for your own upload UI. They also work in Preact through
// `preact/compat`.

import {
  type CSSProperties,
  type DragEvent,
  type HTMLAttributes,
  type ReactNode,
  type RefObject,
  type SyntheticEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AssetSession,
  assetAlt,
  getAssetAspectRatio,
  getAssetView,
  getAssetViewKey,
  getPeakHeights,
  getPlayedPercent,
  INSTANT_LOAD_MS,
  isImageReady,
} from "./ui/Asset";
import {
  AssetViewerMount,
  getMountedViewerOptions,
  isMountedViewerKind,
} from "./ui/AssetViewerMount";
import type {
  UploadControllerOptions,
  UploaderProps,
  UseCalmLensUploadResult,
} from "./ui/BrowserUpload";
import { widgetButtons } from "./ui/Button";
import { renderFileIconSvg } from "./ui/FileIcons";
import { ICON_ATTRIBUTES, type IconName, iconPath, type WidgetIcons } from "./ui/Icons";
import { MediaStreamPlayer } from "./ui/MediaStream";
import {
  describeUploader,
  describeUploadItem,
  formatMessage,
  isUploadItemBusy,
  resolveMessages,
} from "./ui/Messages";
import { ASSET_FILE_ICON_SIZE, type AssetProps } from "./ui/Props";
import { assetSheets, uploaderSheets, WidgetStyles } from "./ui/ReactStyles";
import {
  useOwnController,
  useCalmLensUpload as useSharedCalmLensUpload,
  useUploadSnapshot,
} from "./ui/ReactUpload";
import { renderViewerPreview } from "./ui/ServerPreview";
import type { UploadFile } from "./ui/UploadController";
import { syncUploaderTheme, uploaderThemeKey } from "./ui/UploaderTheme";

function reactButton(action: keyof typeof widgetButtons) {
  const { class: className, ...props } = widgetButtons[action];
  return { className, ...props };
}

export * from "./comments/React";
export * from "./composer/React";
export * from "./media/React";
export * from "./ui";
export type {
  CalmLensUpload,
  UploadControllerOptions,
  UploaderProps,
  UploadItem,
  UploadSnapshot,
  UseCalmLensUploadResult,
} from "./ui/BrowserUpload";
export { createUploadController } from "./ui/BrowserUpload";
export { CalmLensProvider, type CalmLensProviderProps } from "./ui/ReactUpload";
export * from "./viewers/React";

/**
 * Uploads files through an uploader and re-renders as each one uploads and is checked. Use
 * it to build your own upload UI; `CalmLensUploader` is built on it. Uploads still running when
 * the component unmounts are cancelled.
 */
export const useCalmLensUpload = <F extends UploadFile = File>(
  options: UploadControllerOptions<F>,
): UseCalmLensUploadResult<F> => useSharedCalmLensUpload(options);

const joinClassNames = (...names: (string | false | undefined)[]) =>
  names.filter(Boolean).join(" ");

const Icon = ({ name, icons }: { name: IconName; icons?: WidgetIcons }) => {
  const {
    "stroke-width": strokeWidth,
    "stroke-linecap": strokeLinecap,
    "stroke-linejoin": strokeLinejoin,
    "aria-hidden": ariaHidden,
    ...rest
  } = ICON_ATTRIBUTES;
  return (
    <svg
      {...rest}
      strokeWidth={strokeWidth}
      strokeLinecap={strokeLinecap}
      strokeLinejoin={strokeLinejoin}
      aria-hidden={ariaHidden}
    >
      <path d={iconPath(name, icons)} />
    </svg>
  );
};

/** Leaves out the stylesheet the components render, so you can style the `calmlens-*` classes. */
type StyleOptions = { unstyled?: boolean };

export type CalmLensUploaderProps = UploaderProps &
  StyleOptions & {
    className?: string;
    style?: CSSProperties;
  };

/**
 * A drop zone and file list that uploads through an uploader, shows each file's progress
 * and moderation decision, and reports finished uploads to `onUploaded`.
 */
export function CalmLensUploader({
  disabled,
  capture,
  camera,
  theme,
  font,
  messages: overrides,
  icons,
  unstyled,
  controller: external,
  className,
  style,
  ...options
}: CalmLensUploaderProps) {
  const root = useRef<HTMLDivElement>(null);
  const own = useOwnController(
    // The site's human check shows below the uploader, in the colour scheme the theme applied.
    { element: () => root.current, ...options },
    !external,
  );
  const upload = useUploadSnapshot(external ?? own);
  const { accept, multiple } = upload.controller.options;
  const messages = useMemo(() => resolveMessages(overrides), [overrides]);
  const view = describeUploader(upload, upload.controller.options, messages);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const { controller } = upload;
  const { uploaderId, baseUrl } = controller.options;
  // The theme applies again only when its values, or the uploader whose own it reads, change.
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    return syncUploaderTheme(element, { theme, font }, () => controller.loadTheme());
  }, [uploaderThemeKey({ theme, font }), uploaderId, baseUrl, controller]);

  const openPicker = () => {
    if (!disabled) input.current?.click();
  };
  const openCamera = () => {
    if (!disabled) cameraInput.current?.click();
  };
  const onDragOver = (event: DragEvent) => {
    event.preventDefault();
    if (!disabled) setDragging(true);
  };

  return (
    <div ref={root} className={joinClassNames("calmlens-uploader", className)} style={style}>
      <WidgetStyles sheets={uploaderSheets} unstyled={unstyled} />
      {view.showDropzone && (
        // Keyboard users open the picker with the button; the zone adds drop and click targets.
        // biome-ignore lint/a11y/noStaticElementInteractions: the button inside is the accessible control
        <div
          className="calmlens-dropzone"
          data-dragging={dragging || undefined}
          data-disabled={disabled || undefined}
          onClick={openPicker}
          onDragOver={onDragOver}
          onDragEnter={onDragOver}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null))
              setDragging(false);
          }}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            if (!disabled) upload.addFiles(event.dataTransfer.files);
          }}
          onPaste={(event) => {
            if (!disabled && event.clipboardData.files.length)
              upload.addFiles(event.clipboardData.files);
          }}
        >
          <span className="calmlens-dropzone__icon">
            <Icon icons={icons} name="upload" />
          </span>
          <div className="calmlens-dropzone__text">
            <p className="calmlens-dropzone__title">
              {dragging ? messages.dropzoneTitleDragging : messages.dropzoneTitle}
            </p>
            {view.hint && <p className="calmlens-dropzone__hint">{view.hint}</p>}
          </div>
          <div className="calmlens-dropzone__actions">
            <button
              {...reactButton("choose")}
              disabled={disabled}
              onClick={(event) => {
                event.stopPropagation();
                openPicker();
              }}
            >
              {view.chooseLabel}
            </button>
            {camera && (
              <button
                {...reactButton("camera")}
                disabled={disabled}
                onClick={(event) => {
                  event.stopPropagation();
                  openCamera();
                }}
              >
                <Icon icons={icons} name="camera" />
                {messages.useCamera}
              </button>
            )}
          </div>
        </div>
      )}
      {camera && (
        <input
          ref={cameraInput}
          type="file"
          hidden
          accept={accept}
          capture="environment"
          disabled={disabled}
          data-camera=""
          onChange={(event) => {
            if (event.target.files) upload.addFiles(event.target.files);
            event.target.value = "";
          }}
        />
      )}
      <input
        ref={input}
        type="file"
        hidden
        accept={accept}
        multiple={multiple}
        capture={capture}
        disabled={disabled}
        onChange={(event) => {
          if (event.target.files) upload.addFiles(event.target.files);
          event.target.value = "";
        }}
      />
      {upload.items.length > 0 && (
        <ul className="calmlens-uploads">
          {upload.items.map((item) => {
            const itemView = describeUploadItem(item, messages, icons);
            return (
              <li
                key={item.key}
                className="calmlens-upload"
                data-stage={item.stage}
                data-outcome={itemView.outcome}
              >
                {item.previewUrl ? (
                  <img className="calmlens-upload__thumb" src={item.previewUrl} alt="" />
                ) : (
                  <span
                    className="calmlens-upload__thumb"
                    data-kind="file"
                    aria-hidden="true"
                    dangerouslySetInnerHTML={{ __html: itemView.fileIcon }}
                  />
                )}
                <div className="calmlens-upload__body">
                  <span className="calmlens-upload__name">{item.file.name}</span>
                  <span className="calmlens-upload__size">{itemView.size}</span>
                  {itemView.busy && (
                    <progress
                      className="calmlens-progress"
                      aria-label={itemView.message}
                      max={100}
                      value={itemView.progressPercent}
                    />
                  )}
                  {itemView.message && (
                    <p className="calmlens-upload__message" role="status">
                      {itemView.message}
                    </p>
                  )}
                </div>
                <div className="calmlens-upload__actions">
                  {!view.showDropzone && (
                    <button
                      {...reactButton("chooseAnother")}
                      disabled={disabled}
                      onClick={openPicker}
                    >
                      {messages.chooseAnother}
                    </button>
                  )}
                  {itemView.canRetry && (
                    <button
                      {...reactButton("retry")}
                      aria-label={messages.retry}
                      title={messages.retry}
                      onClick={() => upload.retry(item.key)}
                    >
                      <Icon icons={icons} name="retry" />
                    </button>
                  )}
                  <button
                    {...reactButton("remove")}
                    aria-label={itemView.removeLabel}
                    title={itemView.removeLabel}
                    onClick={() =>
                      isUploadItemBusy(item) ? upload.cancel(item.key) : upload.remove(item.key)
                    }
                  >
                    <Icon icons={icons} name="remove" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export type CalmLensAssetProps = AssetProps &
  StyleOptions &
  Omit<
    HTMLAttributes<HTMLElement>,
    "children" | "placeholder" | "onLoad" | "onError" | "onPlay" | "onEnded" | "onTimeUpdate"
  > & {
    /** Replaces the unavailable notice. */
    renderUnavailable?: () => ReactNode;
    /** Replaces the age notice; call `confirm` from your own reveal button. */
    renderAgeGate?: (props: { placeholderUrl?: string; confirm?: () => void }) => ReactNode;
  };

type LoadState = "loading" | "loaded" | "error";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

/** Audio's waveform: the preview still, with the played part of its peaks drawn over it. */
const Waveform = ({
  url,
  peaks,
  progressRef,
}: {
  url: string | undefined;
  peaks: readonly number[] | undefined;
  progressRef: RefObject<HTMLDivElement | null>;
}) => {
  const bars = useMemo(
    () =>
      peaks
        ? getPeakHeights(peaks).map((height, index) => (
            <span key={index} style={{ height: `${height}%` }} />
          ))
        : null,
    [peaks],
  );
  if (!url && !peaks) return null;
  return (
    <div className="calmlens-asset__waveform">
      {url && <img className="calmlens-asset__wave" src={url} alt="" aria-hidden="true" />}
      {peaks && (
        // Decorative: the audio element's own controls report its progress.
        <div
          ref={progressRef}
          className="calmlens-asset__progress"
          role="progressbar"
          aria-hidden="true"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={0}
          style={{ "--calmlens-played": "0%" } as CSSProperties}
        >
          <div className="calmlens-asset__peaks">{bars}</div>
          <div className="calmlens-asset__peaks" data-played="">
            {bars}
          </div>
        </div>
      )}
    </div>
  );
};

/**
 * Shows any asset from its asset URL (public, or signed by your server), natively in the page: an
 * image with responsive widths, a website's screenshot and link, video and audio with their
 * adaptive stream, a document, text or spreadsheet viewer, or a preview still or file icon. It
 * reads `{src}/info` once mounted, unless `info` is given, in which case the first render, on the
 * server too, is the real element. Age-restricted content stays behind its blurred placeholder
 * and a reveal button; content the CDN refuses shows the unavailable notice.
 */
export function CalmLensAsset(props: CalmLensAssetProps) {
  const {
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
    unstyled,
    className,
    style,
    ...attributes
  } = props;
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
  };
  const messages = useMemo(() => resolveMessages(overrides), [overrides]);
  const [, setVersion] = useState(0);
  const [session] = useState(() => new AssetSession(() => setVersion((count) => count + 1)));
  const [streams] = useState(
    () =>
      new MediaStreamPlayer((media) => {
        session.mediaFailed({
          position: media.currentTime || 0,
          playing: !media.paused && !media.ended,
        });
        return true;
      }),
  );
  const [viewers] = useState(() => new AssetViewerMount());
  const [mounted, setMounted] = useState(false);
  const state = session.update(options);
  // The caller's alt, or the asset's own once its info arrives.
  const alt = assetAlt(altProp, state.info);
  const view = getAssetView(options, state);
  const loadKey = getAssetViewKey(view);
  const [load, setLoad] = useState<{ key: string; state: LoadState; instant: boolean }>({
    key: loadKey,
    state: "loading",
    instant: false,
  });
  const current =
    load.key === loadKey ? load : { key: loadKey, state: "loading" as const, instant: false };
  const waveformProgressRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const loadStartedAt = useRef(0);
  const media = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const viewerRoot = useRef<HTMLDivElement>(null);
  const callbacks = useRef({ onLoad, onError, onAvailabilityChange });
  callbacks.current = { onLoad, onError, onAvailabilityChange };

  useIsomorphicLayoutEffect(() => {
    session.adoptFailedImage(imageRef.current);
    if (session.adoptLoadedMedia(media.current)) {
      setLoad({ key: loadKey, state: "loaded", instant: false });
    }
  }, []);
  useEffect(() => setMounted(true), []);
  // The info is read once mounted, never during server rendering.
  useEffect(() => session.load());
  // An image already in the browser's memory cache (or loaded before hydration) shows immediately
  // before first paint, without fading in.
  useIsomorphicLayoutEffect(() => {
    loadStartedAt.current = performance.now();
    if (waveformProgressRef.current) {
      waveformProgressRef.current.setAttribute("aria-valuenow", "0");
      waveformProgressRef.current.style.setProperty("--calmlens-played", "0%");
    }
    if (isImageReady(imageRef.current)) {
      setLoad({ key: loadKey, state: "loaded", instant: true });
    }
  }, [loadKey]);
  useEffect(() => {
    if (current.state === "loaded") callbacks.current.onLoad?.();
    if (current.state === "error") callbacks.current.onError?.();
  }, [current.key, current.state]);
  // What was shown of an available asset failed to load: a load error.
  useEffect(() => {
    if (state.failed) callbacks.current.onError?.();
  }, [state.failed]);
  const availability =
    view.kind === "unavailable"
      ? "unavailable"
      : view.kind === "age-restricted"
        ? "age-restricted"
        : view.kind === "pending"
          ? undefined
          : "available";
  useEffect(() => {
    if (availability) callbacks.current.onAvailabilityChange?.(availability);
  }, [availability]);

  const viewerKind = isMountedViewerKind(view.kind) && mounted ? view.kind : undefined;
  // Every render: the viewer loads again only when what it shows changed.
  useEffect(() => {
    viewers.update(
      viewerRoot.current,
      viewerKind,
      getMountedViewerOptions(options, session),
      (viewerState) => {
        if (viewerState !== "loading")
          setLoad({ key: loadKey, state: viewerState, instant: false });
      },
    );
  });
  useEffect(() => () => viewers.destroy(), [viewers]);
  // A video or audio stream plays through its element, so it starts after the render.
  useEffect(() => streams.update(media.current, view));
  useEffect(() => () => streams.stop(), [streams]);

  const ratio = getAssetAspectRatio(view, state.info, aspectRatio);
  const placeholderUrl =
    "placeholderUrl" in view &&
    (view.kind === "age-restricted" ||
      view.kind === "pending" ||
      (current.state !== "error" && !(current.state === "loaded" && current.instant)))
      ? view.placeholderUrl
      : undefined;
  const onMediaError = (element: HTMLMediaElement) => {
    if (streams.recover(element)) return;
    session.mediaFailed({
      position: element.currentTime || 0,
      playing: !element.paused && !element.ended,
    });
  };
  const playerEvents = {
    onLoadedMetadata: (event: SyntheticEvent<HTMLMediaElement>) => {
      session.mediaLoaded(event.currentTarget);
      setLoad({ key: loadKey, state: "loaded", instant: false });
    },
    onError: (event: SyntheticEvent<HTMLMediaElement>) => onMediaError(event.currentTarget),
    onPlay,
    onEnded,
    onTimeUpdate: (event: SyntheticEvent<HTMLMediaElement>) => {
      if (view.kind === "audio" && waveformProgressRef.current) {
        const percent = getPlayedPercent(event.currentTarget);
        waveformProgressRef.current.setAttribute("aria-valuenow", String(percent));
        waveformProgressRef.current.style.setProperty("--calmlens-played", `${percent}%`);
      }
      onTimeUpdate?.(event.currentTarget.currentTime);
    },
  };
  const confirm = onAgeConfirmRequest;
  const imageElement = (shown: Extract<typeof view, { kind: "image" | "website" }>) => (
    <img
      key={loadKey}
      ref={imageRef}
      className="calmlens-asset__content"
      src={shown.src}
      srcSet={shown.srcSet}
      sizes={shown.srcSet ? (image?.sizes ?? (lazy ? "auto, 100vw" : "100vw")) : undefined}
      alt={alt}
      width={shown.width}
      height={shown.height}
      loading={lazy ? "lazy" : undefined}
      decoding="async"
      fetchPriority={fetchPriority}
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
      onError={() => session.failed()}
    />
  );

  return (
    <figure
      {...attributes}
      className={joinClassNames("calmlens-asset", className)}
      data-kind={view.kind}
      data-state={current.state}
      data-instant={current.instant ? "" : undefined}
      data-sized={ratio ? "" : undefined}
      aria-busy={view.kind === "pending" ? true : undefined}
      style={
        {
          aspectRatio: ratio,
          "--calmlens-average-color": state.info?.content?.preview?.averageColor ?? undefined,
          "--calmlens-fit": fit,
          ...style,
        } as CSSProperties
      }
    >
      <WidgetStyles sheets={assetSheets} unstyled={unstyled} />
      {placeholderUrl && (
        <img
          className="calmlens-asset__placeholder"
          src={placeholderUrl}
          alt=""
          aria-hidden="true"
        />
      )}
      {view.kind === "image" && imageElement(view)}
      {view.kind === "website" && (
        <>
          {view.link && (
            <div className="calmlens-asset__bar">
              <a
                className={widgetButtons.website.class}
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
            className="calmlens-asset__scroll"
            aria-label={alt || undefined}
            // biome-ignore lint/a11y/noNoninteractiveTabindex: the screenshot scrolls, so keyboards must reach it
            tabIndex={0}
          >
            {imageElement(view)}
          </section>
        </>
      )}
      {view.kind === "video" && (
        <video
          ref={media}
          className="calmlens-asset__content"
          src={view.stream ? undefined : view.src}
          poster={view.poster}
          controls={video?.controls ?? true}
          autoPlay={video?.autoPlay}
          muted={video?.muted}
          loop={video?.loop}
          playsInline
          preload="metadata"
          // The captions come from the CDN, another origin, which a track loads only through CORS.
          crossOrigin={view.captions ? "anonymous" : undefined}
          aria-label={alt || undefined}
          {...playerEvents}
        >
          {view.captions && (
            <track
              kind="captions"
              src={view.captions.src}
              srcLang={view.captions.language}
              label={messages.captions}
              default
            />
          )}
        </video>
      )}
      {view.kind === "audio" && (
        <>
          <Waveform url={view.waveformUrl} peaks={view.peaks} progressRef={waveformProgressRef} />
          <audio
            ref={media}
            className="calmlens-asset__content"
            src={view.stream ? undefined : view.src}
            controls={video?.controls ?? true}
            autoPlay={video?.autoPlay}
            muted={video?.muted}
            loop={video?.loop}
            preload="metadata"
            aria-label={alt || undefined}
            {...playerEvents}
          />
        </>
      )}
      {view.kind === "document" && !viewerKind && (
        <>
          {view.still && (
            <img className="calmlens-asset__content" src={view.still} alt={alt} decoding="async" />
          )}
          <a
            className={widgetButtons.document.class}
            href={view.src}
            target="_blank"
            rel="noopener noreferrer"
          >
            {messages.openDocument}
          </a>
        </>
      )}
      {!mounted && (view.kind === "text" || view.kind === "spreadsheet") && (
        <div
          className="calmlens-asset__viewer"
          dangerouslySetInnerHTML={{
            __html: renderViewerPreview(view.kind, getMountedViewerOptions(options, session)),
          }}
        />
      )}
      {/* The viewer owns this element's children; React renders none. */}
      {viewerKind && <div ref={viewerRoot} className="calmlens-asset__viewer" />}
      {view.kind === "file" && (
        <span
          className="calmlens-asset__file"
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
      {view.kind === "age-restricted" &&
        (renderAgeGate ? (
          renderAgeGate({ placeholderUrl: view.placeholderUrl, confirm })
        ) : (
          <figcaption className="calmlens-asset__notice">
            <strong>{messages.sensitiveTitle}</strong>
            <p>{messages.sensitiveBody}</p>
            {confirm && (
              <button {...reactButton("reveal")} onClick={confirm}>
                {messages.reveal}
              </button>
            )}
          </figcaption>
        ))}
      {view.kind === "unavailable" &&
        (renderUnavailable ? (
          renderUnavailable()
        ) : (
          <figcaption className="calmlens-asset__notice">
            <p>
              <Icon icons={icons} name="unavailable" />
              <span className="calmlens-asset__label">{messages.unavailable}</span>
            </p>
          </figcaption>
        ))}
    </figure>
  );
}
