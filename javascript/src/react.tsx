"use client";

// React components for uploads and assets: `CalmLensUploader`, `CalmLensAsset` and the
// `useCalmLensUpload` hook for your own upload UI. They also work in Preact through
// `preact/compat`.

import {
  type CSSProperties,
  type DragEvent,
  forwardRef,
  type HTMLAttributes,
  type ReactNode,
  type RefObject,
  type SyntheticEvent,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { AssetAvailability } from "./client/CalmLensTypes";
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
import { toInputAccept } from "./ui/FileAccept";
import { renderFileIconSvg } from "./ui/FileIcons";
import {
  ICON_ATTRIBUTES,
  type IconName,
  iconPath,
  mergeIcons,
  OUTCOME_ICONS,
  type WidgetIcons,
} from "./ui/Icons";
import { MediaStreamPlayer } from "./ui/MediaStream";
import {
  describeUploader,
  describeUploadItem,
  formatMessage,
  isUploadItemBusy,
  resolveMessages,
} from "./ui/Messages";
import { ASSET_FILE_ICON_SIZE, type AssetProps } from "./ui/Props";
import { useCalmLensContext } from "./ui/ReactContext";
import { assetSheets, uploaderSheets } from "./ui/ReactStyleSheets";
import { WidgetStyles } from "./ui/ReactStyles";
import {
  useOwnController,
  useCalmLensUpload as useSharedCalmLensUpload,
  useUploadSnapshot,
} from "./ui/ReactUpload";
import { renderViewerPreview } from "./ui/ServerPreview";
import type { UploadController, UploadFile } from "./ui/UploadController";
import { syncUploaderTheme, uploaderThemeKey } from "./ui/UploaderTheme";

function reactButton(action: keyof typeof widgetButtons) {
  return widgetButtons[action];
}

export * from "./chat/React";
export * from "./comments/React";
export * from "./composer/React";
export * from "./media/React";
export * from "./photos/React";
export * from "./queue/React";
export * from "./report/React";
export * from "./reviews/React";
export type { MountedViewerKind } from "./ui/AssetViewerMount";
export {
  AssetViewerMount,
  getMountedViewerOptions,
  isMountedViewerKind,
} from "./ui/AssetViewerMount";
export type {
  CalmLensUpload,
  UploadControllerOptions,
  UploaderProps,
  UploadItem,
  UploadSnapshot,
  UseCalmLensUploadResult,
} from "./ui/BrowserUpload";
export { createUploadController } from "./ui/BrowserUpload";
export { widgetButtons } from "./ui/Button";
export * from "./ui/Core";
export * from "./ui/chat";
export * from "./ui/comments";
export * from "./ui/composer";
export type { HlsLoader, PdfLoaders } from "./ui/MediaLibraries";
export { enableHls, enablePdf } from "./ui/MediaLibraries";
export { MediaStreamPlayer } from "./ui/MediaStream";
export * from "./ui/photos";
export * from "./ui/picker";
export * from "./ui/queue";
export {
  type CalmLensContextValue,
  CalmLensProvider,
  type CalmLensProviderProps,
  useCalmLensContext,
} from "./ui/ReactUpload";
export * from "./ui/report";
export * from "./ui/reviews";
export * from "./ui/ServerPreview";
export * from "./ui/SiteTheme";
export * from "./ui/ThemeColors";
export * from "./ui/viewers";
export * from "./viewers/React";

/**
 * Uploads files through an uploader and re-renders as each one uploads and is checked. Use
 * it to build your own upload UI; `CalmLensUploader` is built on it. Uploads still running when
 * the component unmounts are cancelled.
 */
export const useCalmLensUpload = <F extends UploadFile = File>(
  options: UploadControllerOptions<F>,
): UseCalmLensUploadResult<F> => useSharedCalmLensUpload(options);

const Icon = ({
  name,
  icons,
  size,
  part,
}: {
  name: IconName;
  icons?: WidgetIcons;
  size?: number;
  part?: string;
}) => {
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
      width={size ?? rest.width}
      height={size ?? rest.height}
      data-cl-part={part}
      strokeWidth={strokeWidth}
      strokeLinecap={strokeLinecap}
      strokeLinejoin={strokeLinejoin}
      aria-hidden={ariaHidden}
    >
      <path d={iconPath(name, icons)} />
    </svg>
  );
};

/** Leaves out the stylesheet the components render, so you can style the `[data-cl-widget]` / `[data-cl-part]` attributes. */
type StyleOptions = {
  unstyled?: boolean;
  /** CSP nonce for hoisted widget `<style>` tags when not using `CalmLensProvider.styleNonce`. */
  styleNonce?: string;
};

export interface CalmLensUploaderHandle<F extends UploadFile = UploadFile> {
  readonly element: HTMLDivElement | null;
  readonly controller: UploadController<F>;
  openPicker(): void;
  openCamera(): void;
  start(): void;
  clear(): void;
  focus(): void;
}

export type CalmLensUploaderProps<F extends UploadFile = File> = UploaderProps<F> &
  StyleOptions &
  Omit<HTMLAttributes<HTMLDivElement>, "children" | keyof UploaderProps<F>> & {
    className?: string;
    style?: CSSProperties;
  };

const UPLOADER_CONTROLLER_OPTION_NAMES = /* @__PURE__ */ new Set<string>([
  "projectId",
  "uploaderId",
  "upload",
  "checkStatus",
  "token",
  "getToken",
  "tokenUrl",
  "accept",
  "maxFileSizeInBytes",
  "maxFileSize",
  "byType",
  "crop",
  "autoUpload",
  "multiple",
  "maxFiles",
  "concurrency",
  "decisionTimeoutMs",
  "baseUrl",
  "fetch",
  "humanCheck",
  "cdnBaseUrl",
  "element",
  "messages",
  "createClient",
  "checkUpload",
  "onUploaded",
  "onRejected",
  "onFailed",
  "onRemoved",
]);

/**
 * A drop zone and file list that uploads through an uploader, shows each file's progress
 * and moderation decision, and reports finished uploads to `onUploaded`.
 */
export const CalmLensUploader = /* @__PURE__ */ forwardRef<
  CalmLensUploaderHandle<File>,
  CalmLensUploaderProps<File>
>(function CalmLensUploader(
  {
    disabled,
    capture,
    camera,
    theme: themeProp,
    font,
    messages: overrides,
    icons: iconsProp,
    unstyled,
    styleNonce,
    controller: external,
    className,
    style,
    ...rest
  },
  ref,
) {
  const ctx = useCalmLensContext<File>();
  const options: Record<string, unknown> = {};
  const domProps: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(rest)) {
    (UPLOADER_CONTROLLER_OPTION_NAMES.has(name) ? options : domProps)[name] = value;
  }
  const theme = themeProp !== undefined ? themeProp : ctx?.theme;
  const icons = mergeIcons(ctx?.icons, iconsProp);
  const mergedOverrides =
    ctx?.messages || overrides ? { ...ctx?.messages, ...overrides } : undefined;
  const root = useRef<HTMLDivElement>(null);
  const own = useOwnController<File>(
    // The site's human check shows below the uploader, in the colour scheme the theme applied.
    { element: () => root.current, messages: mergedOverrides, ...options },
    !external,
  );
  const upload = useUploadSnapshot(external ?? own);
  const { multiple } = upload.controller.options;
  const accept = toInputAccept(upload.controller.options.accept);
  const messages = useMemo(() => resolveMessages(mergedOverrides), [mergedOverrides]);
  const view = describeUploader(upload, upload.controller.options, messages);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const { controller } = upload;
  const { projectId, uploaderId, baseUrl, token } = controller.options;
  const tokenKey = typeof token === "string" ? token : "";
  // The theme applies again only when its values, or the project whose own it reads, change.
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    return syncUploaderTheme(element, { theme, font }, () => controller.loadTheme());
  }, [uploaderThemeKey({ theme, font }), projectId, uploaderId, baseUrl, tokenKey, controller]);

  const openPicker = () => {
    if (!disabled) input.current?.click();
  };
  const openCamera = () => {
    if (!disabled) cameraInput.current?.click();
  };

  useImperativeHandle(
    ref,
    () => ({
      get element() {
        return root.current;
      },
      controller,
      openPicker,
      openCamera,
      start() {
        void controller.start();
      },
      clear() {
        controller.clear();
      },
      focus() {
        const button = root.current?.querySelector<HTMLElement>(
          '[data-cl-part="dropzone-actions"] button, button',
        );
        if (button) button.focus();
        else root.current?.focus();
      },
    }),
    [controller, disabled],
  );

  const onDragOver = (event: DragEvent) => {
    event.preventDefault();
    if (!disabled) setDragging(true);
  };

  return (
    <div
      {...(domProps as HTMLAttributes<HTMLDivElement>)}
      ref={root}
      className={className}
      data-cl-widget="uploader"
      style={style}
    >
      <WidgetStyles sheets={uploaderSheets} unstyled={unstyled} nonce={styleNonce} />
      {view.showDropzone && (
        // Keyboard users open the picker with the button; the zone adds drop and click targets.
        // biome-ignore lint/a11y/noStaticElementInteractions: the button inside is the accessible control
        <div
          data-cl-part="dropzone"
          data-cl-dragging={dragging || undefined}
          data-cl-disabled={disabled || undefined}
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
          <span data-cl-part="dropzone-icon">
            <Icon icons={icons} name="upload" />
          </span>
          <div data-cl-part="dropzone-text">
            <p data-cl-part="dropzone-title">
              {dragging ? messages.dropzoneTitleDragging : messages.dropzoneTitle}
            </p>
            {view.hint && <p data-cl-part="dropzone-hint">{view.hint}</p>}
          </div>
          <div data-cl-part="dropzone-actions">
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
          data-cl-camera=""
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
        <ul data-cl-part="uploads">
          {upload.items.map((item) => {
            const itemView = describeUploadItem(item, messages, icons);
            return (
              <li
                key={item.key}
                data-cl-part="upload"
                data-cl-stage={item.stage}
                data-cl-outcome={itemView.outcome}
              >
                {item.previewUrl ? (
                  <span data-cl-part="upload-thumb">
                    <img src={item.previewUrl} alt="" />
                  </span>
                ) : (
                  <span
                    data-cl-part="upload-thumb"
                    data-cl-kind="file"
                    aria-hidden="true"
                    dangerouslySetInnerHTML={{ __html: itemView.fileIcon }}
                  />
                )}
                <div data-cl-part="upload-body">
                  <span data-cl-part="upload-name">{item.file.name}</span>
                  <span data-cl-part="upload-size">{itemView.size}</span>
                  {itemView.busy && (
                    <progress
                      data-cl-part="upload-progress"
                      aria-label={itemView.message}
                      max={100}
                      value={itemView.progressPercent}
                    />
                  )}
                  {itemView.message && (
                    <p data-cl-part="upload-message" role="status">
                      {itemView.outcome && (
                        <Icon
                          name={OUTCOME_ICONS[itemView.outcome]}
                          icons={icons}
                          size={14}
                          part="status-icon"
                        />
                      )}
                      <span>{itemView.message}</span>
                    </p>
                  )}
                </div>
                <div data-cl-part="upload-actions">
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
});

export interface CalmLensAssetHandle {
  readonly element: HTMLElement | null;
  refresh(): Promise<string>;
  play(): Promise<void> | undefined;
  pause(): void;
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
  onSeek,
}: {
  url: string | undefined;
  peaks: readonly number[] | undefined;
  progressRef: RefObject<HTMLDivElement | null>;
  onSeek?: (ratio: number) => void;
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
    // biome-ignore lint/a11y/noStaticElementInteractions: pointer seek convenience on decorative waveform; native audio controls provide keyboard seek
    <div
      data-cl-part="asset-waveform"
      onClick={(event) => {
        if (!onSeek) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (rect.width <= 0) return;
        onSeek(Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)));
      }}
    >
      {url && <img data-cl-part="asset-wave" src={url} alt="" aria-hidden="true" />}
      {peaks && (
        // Decorative: the audio element's own controls report its progress.
        <div
          ref={progressRef}
          data-cl-part="asset-progress"
          aria-hidden="true"
          style={{ "--calmlens-played": "0%" } as CSSProperties}
        >
          <div data-cl-part="asset-peaks">{bars}</div>
          <div data-cl-part="asset-peaks" data-cl-played="">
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
export const CalmLensAsset = /* @__PURE__ */ forwardRef<CalmLensAssetHandle, CalmLensAssetProps>(
  function CalmLensAsset(props, ref) {
    const ctx = useCalmLensContext();
    const {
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
      icons: iconsProp,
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
      styleNonce,
      className,
      style,
      ...attributes
    } = props;
    const viewerClaims =
      ctx?.viewerClaims || viewerClaimsProp
        ? { ...ctx?.viewerClaims, ...viewerClaimsProp }
        : undefined;
    const overrides =
      ctx?.messages || overridesProp ? { ...ctx?.messages, ...overridesProp } : undefined;
    const icons = mergeIcons(ctx?.icons, iconsProp);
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
    const rootRef = useRef<HTMLElement>(null);
    const messages = useMemo(() => resolveMessages(overrides), [overrides]);
    const [, setVersion] = useState(0);
    const [session] = useState(() => new AssetSession(() => setVersion((count) => count + 1)));
    const callbacks = useRef({ onLoad, onError, onAvailabilityChange, onExpired });
    useIsomorphicLayoutEffect(() => {
      callbacks.current = { onLoad, onError, onAvailabilityChange, onExpired };
    });
    const [streams] = useState(
      () =>
        new MediaStreamPlayer((mediaEl) => {
          if (!callbacks.current.onExpired) return false;
          session.mediaFailed(
            {
              position: mediaEl.currentTime || 0,
              playing: !mediaEl.paused && !mediaEl.ended,
            },
            new Error(mediaEl.error?.message || "Failed to load media stream"),
          );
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
    const [load, setLoad] = useState<{
      key: string;
      state: LoadState;
      instant: boolean;
      error?: Error;
    }>({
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

    useImperativeHandle(
      ref,
      () => ({
        get element() {
          return rootRef.current;
        },
        refresh() {
          return session.refresh();
        },
        play() {
          return media.current?.play();
        },
        pause() {
          media.current?.pause();
        },
      }),
      [session],
    );

    useIsomorphicLayoutEffect(() => {
      session.adoptFailedImage(imageRef.current);
      if (session.adoptFailedMedia(media.current)) return;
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
        waveformProgressRef.current.style.setProperty("--calmlens-played", "0%");
      }
      if (isImageReady(imageRef.current)) {
        setLoad({ key: loadKey, state: "loaded", instant: true });
      }
    }, [loadKey]);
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
      if (state.failed)
        callbacks.current.onError?.(state.error ?? new Error("Failed to load asset"));
    }, [state.failed]);
    const availability =
      view.kind === "unavailable"
        ? "unavailable"
        : view.kind === "age-restricted"
          ? "age-restricted"
          : view.kind === "pending"
            ? undefined
            : "available";
    const emittedAvailability = useRef<AssetAvailability | undefined>(undefined);
    useEffect(() => {
      if (availability && availability !== emittedAvailability.current) {
        emittedAvailability.current = availability;
        callbacks.current.onAvailabilityChange?.(availability);
      }
    }, [availability]);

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
      session.mediaFailed(
        {
          position: element.currentTime || 0,
          playing: !element.paused && !element.ended,
        },
        new Error(element.error?.message || "Failed to load media"),
      );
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
        data-cl-part="asset-content"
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
        onError={() => session.failed(new Error("Failed to load image"))}
      />
    );

    return (
      <figure
        {...attributes}
        ref={rootRef}
        className={className}
        data-cl-widget="asset"
        data-cl-kind={view.kind}
        data-cl-state={current.state}
        data-cl-instant={current.instant ? "" : undefined}
        data-cl-sized={ratio ? "" : undefined}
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
        <WidgetStyles sheets={assetSheets} unstyled={unstyled} nonce={styleNonce} />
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
        {view.kind === "video" && (
          <video
            ref={media}
            data-cl-part="asset-content"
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
            <Waveform
              url={view.waveformUrl}
              peaks={view.peaks}
              progressRef={waveformProgressRef}
              onSeek={(ratio) => {
                const el = media.current;
                if (el && Number.isFinite(el.duration) && el.duration > 0) {
                  el.currentTime = ratio * el.duration;
                }
              }}
            />
            <audio
              ref={media}
              data-cl-part="asset-content"
              src={view.stream ? undefined : view.src}
              controls={video?.controls ?? true}
              autoPlay={video?.autoPlay}
              muted={video?.muted}
              loop={video?.loop}
              preload="metadata"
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
            </audio>
          </>
        )}
        {view.kind === "document" && !viewerKind && (
          <>
            {view.still && (
              <img data-cl-part="asset-content" src={view.still} alt={alt} decoding="async" />
            )}
            <a
              {...widgetButtons.document}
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
        {view.kind === "age-restricted" &&
          (renderAgeGate ? (
            renderAgeGate({ placeholderUrl: view.placeholderUrl, confirm })
          ) : (
            <figcaption data-cl-part="asset-notice">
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
            <figcaption data-cl-part="asset-notice">
              <p>
                <Icon icons={icons} name="unavailable" />
                <span data-cl-part="asset-label">{messages.unavailable}</span>
              </p>
            </figcaption>
          ))}
      </figure>
    );
  },
);
