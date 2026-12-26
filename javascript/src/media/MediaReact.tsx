"use client";
// Pure media React components (`CalmLensImage` and `CalmLensVideo`). Kept separate from
// `PickerReact` so importing `CalmLensImage` pulls no picker, lit-html, or `WIDGET_STYLES` CSS.

import {
  type CSSProperties,
  forwardRef,
  type ImgHTMLAttributes,
  type SyntheticEvent,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type VideoHTMLAttributes,
} from "react";
import {
  getImageView,
  IMAGE_PLACEHOLDER_PROPERTY,
  type ImageOptions,
  placeholderCssValue,
} from "../ui/Image";
import { MediaStreamPlayer } from "../ui/MediaStream";
import { mediaSheets } from "../ui/MediaStyles";
import { hasFailed, PendingImage } from "../ui/PendingImage";
import { useCalmLensContext } from "../ui/ReactContext";
import { WidgetStyles } from "../ui/ReactStyles";
import { getVideoView, type VideoOptions } from "../ui/Video";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

const IMAGE_OPTION_NAMES = /* @__PURE__ */ new Set<string>([
  "src",
  "alt",
  "widths",
  "sizes",
  "lens",
  "transform",
  "width",
  "height",
  "eager",
  "fetchPriority",
  "placeholder",
  "viewerClaims",
]);

export type CalmLensImageProps = ImageOptions &
  Omit<ImgHTMLAttributes<HTMLImageElement>, keyof ImageOptions | "srcSet" | "loading"> & {
    /**
     * Called when the image fails to load (for example, when a signed URL expires). Returning a
     * new URL (or a promise of one) retries loading once with the fresh URL.
     */
    onExpired?: () => void | string | Promise<string>;
    /** Leaves out the stylesheet, so you can style `[data-cl-widget="image"]` yourself. */
    unstyled?: boolean;
    /** CSP nonce for hoisted widget `<style>` tags when not using `CalmLensProvider.styleNonce`. */
    styleNonce?: string;
  };

/**
 * A responsive image for an asset URL: `srcset` at several widths through the CDN's transforms,
 * lazy loading and a blurred placeholder while it loads. It needs no request before the image's
 * own, so it renders on the server.
 */
export const CalmLensImage = /* @__PURE__ */ forwardRef<HTMLImageElement, CalmLensImageProps>(
  function CalmLensImage(props, ref) {
    const ctx = useCalmLensContext();
    const options: Record<string, unknown> = {};
    const rest: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(props)) {
      (IMAGE_OPTION_NAMES.has(name) ? options : rest)[name] = value;
    }
    const { unstyled, styleNonce, className, style, onLoad, onError, onExpired, ...attributes } =
      rest as Omit<CalmLensImageProps, keyof ImageOptions>;
    const rawOptions = options as unknown as ImageOptions;
    const [refreshed, setRefreshed] = useState<{ forSrc: string; src: string }>();
    const activeSrc = refreshed?.forSrc === rawOptions.src ? refreshed.src : rawOptions.src;
    const attemptedRef = useRef<string | null>(null);
    const mountedRef = useRef(true);
    const onExpiredRef = useRef(onExpired);
    onExpiredRef.current = onExpired;
    useEffect(() => {
      mountedRef.current = true;
      return () => {
        mountedRef.current = false;
      };
    }, []);
    useEffect(() => {
      attemptedRef.current = null;
    }, [rawOptions.src]);
    const effectiveOptions: ImageOptions = {
      ...rawOptions,
      src: activeSrc,
      viewerClaims:
        ctx?.viewerClaims || rawOptions.viewerClaims
          ? { ...ctx?.viewerClaims, ...rawOptions.viewerClaims }
          : undefined,
    };
    const view = getImageView(effectiveOptions);
    const image = useRef<HTMLImageElement>(null);
    useImperativeHandle(ref, () => image.current!, []);
    const [pending] = useState(() => new PendingImage());
    const viewRef = useRef(view);
    viewRef.current = view;
    // An image that loaded before hydration fires no `load` for React; reset loaded state when src changes.
    useIsomorphicLayoutEffect(() => {
      const current = image.current;
      if (!current) return;
      if (current.complete && current.naturalWidth > 0) current.dataset.clLoaded = "";
      else {
        delete current.dataset.clLoaded;
        // Before the first paint
        pending.begin(current, viewRef.current);
      }
      // One that failed before hydration fires no `error` either.
      if (hasFailed(current)) pending.failed(current, viewRef.current);
      return () => pending.stop();
    }, [view.src, pending]);
    return (
      <>
        <WidgetStyles sheets={mediaSheets} unstyled={unstyled} nonce={styleNonce} />
        <img
          {...attributes}
          ref={image}
          // `loading` and `sizes` go before `srcSet` and `src`, so a lazy image isn't fetched eagerly.
          loading={view.loading}
          decoding={view.decoding}
          fetchPriority={view.fetchPriority}
          sizes={view.sizes}
          srcSet={view.srcSet}
          src={view.src}
          alt={(options.alt as string) ?? ""}
          width={view.width}
          height={view.height}
          className={className}
          data-cl-widget="image"
          style={
            view.placeholderUrl
              ? ({
                  ...style,
                  [IMAGE_PLACEHOLDER_PROPERTY]: placeholderCssValue(view.placeholderUrl),
                } as CSSProperties)
              : style
          }
          onLoad={(event: SyntheticEvent<HTMLImageElement>) => {
            if (pending.waiting) return;
            event.currentTarget.dataset.clLoaded = "";
            onLoad?.(event);
          }}
          onError={(event: SyntheticEvent<HTMLImageElement>) => {
            if (pending.waiting) return;
            pending.failed(event.currentTarget, view);
            const callback = onExpiredRef.current;
            if (callback && attemptedRef.current !== view.src) {
              attemptedRef.current = view.src;
              try {
                const result = callback();
                if (result && typeof (result as PromiseLike<unknown>).then === "function") {
                  void Promise.resolve(result).then(
                    (next) => {
                      if (!mountedRef.current) return;
                      if (typeof next === "string" && next) {
                        setRefreshed({ forSrc: rawOptions.src, src: next });
                      } else {
                        onError?.(event);
                      }
                    },
                    () => {
                      if (mountedRef.current) onError?.(event);
                    },
                  );
                  return;
                }
                if (typeof result === "string" && result) {
                  setRefreshed({ forSrc: rawOptions.src, src: result });
                  return;
                }
              } catch {
                // Fall through to onError below.
              }
            }
            onError?.(event);
          }}
        />
      </>
    );
  },
);

const VIDEO_OPTION_NAMES = /* @__PURE__ */ new Set<string>([
  "src",
  "poster",
  "stream",
  "lens",
  "captions",
  "captionsLanguage",
  "messages",
  "viewerClaims",
]);

export type CalmLensVideoProps = VideoOptions &
  Omit<VideoHTMLAttributes<HTMLVideoElement>, keyof VideoOptions> & {
    unstyled?: boolean;
    /** CSP nonce for hoisted widget `<style>` tags when not using `CalmLensProvider.styleNonce`. */
    styleNonce?: string;
  };

/**
 * Plays a video asset: its adaptive (HLS) stream where there is one (natively on Safari and iOS,
 * elsewhere through hls.js, which loads only then), otherwise its rendered file, with its preview
 * still as the poster. Every other prop goes to the `<video>`; `controls` defaults to `true`.
 */
export const CalmLensVideo = /* @__PURE__ */ forwardRef<HTMLVideoElement, CalmLensVideoProps>(
  function CalmLensVideo(props, ref) {
    const ctx = useCalmLensContext();
    const options: Record<string, unknown> = {};
    const rest: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(props)) {
      (VIDEO_OPTION_NAMES.has(name) ? options : rest)[name] = value;
    }
    const {
      unstyled,
      styleNonce,
      className,
      controls = true,
      onError,
      children,
      ...attributes
    } = rest as Omit<CalmLensVideoProps, keyof VideoOptions>;
    const rawOptions = options as unknown as VideoOptions;
    const effectiveOptions: VideoOptions = {
      ...rawOptions,
      viewerClaims:
        ctx?.viewerClaims || rawOptions.viewerClaims
          ? { ...ctx?.viewerClaims, ...rawOptions.viewerClaims }
          : undefined,
      messages:
        ctx?.messages || rawOptions.messages
          ? { ...ctx?.messages, ...rawOptions.messages }
          : undefined,
    };
    const view = getVideoView(effectiveOptions);
    const video = useRef<HTMLVideoElement>(null);
    useImperativeHandle(ref, () => video.current!, []);
    const streams = useRef<MediaStreamPlayer>(undefined);
    useEffect(() => {
      const player = (streams.current ??= new MediaStreamPlayer(() => false));
      player.update(video.current, view);
    });
    useEffect(() => () => streams.current?.stop(), []);
    return (
      <>
        <WidgetStyles sheets={mediaSheets} unstyled={unstyled} nonce={styleNonce} />
        <video
          playsInline
          preload="metadata"
          {...attributes}
          ref={video}
          controls={controls}
          // A stream sets the element's source itself.
          src={view.stream ? undefined : view.src}
          poster={view.poster}
          // The captions come from the CDN, another origin: a track loads only through CORS.
          crossOrigin={view.captions ? "anonymous" : attributes.crossOrigin}
          className={className}
          data-cl-widget="video"
          onError={(event) => {
            if (!streams.current?.recover(event.currentTarget)) onError?.(event);
          }}
        >
          {children}
          {view.captions && (
            <track
              kind="captions"
              src={view.captions.src}
              srcLang={view.captions.language}
              label={view.captions.label}
              default
            />
          )}
        </video>
      </>
    );
  },
);
