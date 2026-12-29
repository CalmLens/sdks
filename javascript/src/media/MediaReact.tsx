"use client";
// Pure media React components (`CalmLensImage` and `CalmLensVideo`). Kept separate from
// `PickerReact` so importing `CalmLensImage` pulls no picker, lit-html, or `WIDGET_STYLES` CSS.

import {
  type CSSProperties,
  forwardRef,
  type ImgHTMLAttributes,
  type ReactEventHandler,
  type Ref,
  type SyntheticEvent,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type VideoHTMLAttributes,
} from "react";
import { mergeClassNames } from "../ui/ClassNames";
import { mergeIcons } from "../ui/Icons";
import {
  getImageView,
  IMAGE_PLACEHOLDER_PROPERTY,
  type ImageOptions,
  placeholderCssValue,
} from "../ui/Image";
import { mediaSheets } from "../ui/MediaStyles";
import { useCalmLensContext } from "../ui/ReactContext";
import { lookAttributes } from "../ui/ReactLook";
import { WidgetStyles } from "../ui/ReactStyles";
import { getVideoView, type VideoOptions } from "../ui/Video";
import { VideoChromeSync } from "../ui/VideoControls";
import { ImageElement, PlayerElement } from "./ReactParts";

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
    return (
      <>
        <WidgetStyles sheets={mediaSheets} unstyled={unstyled} nonce={styleNonce} />
        <ImageElement
          {...attributes}
          ref={ref}
          view={view}
          alt={options.alt as string}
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
          onLoad={onLoad}
          onError={(event: SyntheticEvent<HTMLImageElement>) => {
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

type VideoControlOption = "thumbnails" | "keyboardShortcuts" | "icons" | "classNames";

const VIDEO_OPTION_NAMES = /* @__PURE__ */ new Set<string>([
  "src",
  "poster",
  "stream",
  "lens",
  "captions",
  "captionsLanguage",
  "messages",
  "locale",
  "viewerClaims",
]);

export type CalmLensVideoProps = VideoOptions &
  Omit<VideoHTMLAttributes<HTMLVideoElement>, keyof VideoOptions | "controls"> & {
    /**
     * The browser's controls (`true`, the default), none (`false`) or CalmLens's (`"custom"`).
     * With CalmLens's, `className` and `style` go to the element around the video.
     */
    controls?: boolean | "custom";
    unstyled?: boolean;
    /** CSP nonce for hoisted widget `<style>` tags when not using `CalmLensProvider.styleNonce`. */
    styleNonce?: string;
  };

/**
 * Plays a video asset: its adaptive (HLS) stream where there is one (natively on Safari and iOS,
 * elsewhere through hls.js, which loads only then), otherwise its rendered file, with its preview
 * still as the poster. Every other prop goes to the `<video>`.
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
      thumbnails,
      keyboardShortcuts,
      icons,
      classNames: ownClassNames,
      style,
      onError,
      children,
      ...attributes
    } = rest as Omit<CalmLensVideoProps, Exclude<keyof VideoOptions, VideoControlOption>>;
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
      locale: rawOptions.locale ?? ctx?.locale,
    };
    const { locale, messages } = effectiveOptions;
    const view = getVideoView(effectiveOptions);
    const isCustom = controls === "custom";
    const classNames = mergeClassNames(ctx?.classNames, ownClassNames);
    const look = lookAttributes(className, classNames, isCustom ? locale : undefined);
    const video = useRef<HTMLVideoElement>(null);
    const frame = useRef<HTMLDivElement>(null);
    const [chrome] = useState(() => new VideoChromeSync());
    useImperativeHandle(ref, () => video.current!, [isCustom]);
    useEffect(() =>
      chrome.update(video.current, isCustom ? frame.current : null, {
        thumbnailsUrl: thumbnails,
        keyboardShortcuts,
        icons: mergeIcons(ctx?.icons, icons),
        classNames,
        messages,
        locale,
      }),
    );
    useEffect(() => () => chrome.stop(), [chrome]);
    const player = (
      <PlayerElement
        {...attributes}
        ref={video as Ref<HTMLMediaElement>}
        view={view}
        controls={controls === true}
        {...(isCustom ? {} : { ...look, style })}
        data-cl-widget="video"
        onError={onError as ReactEventHandler<HTMLMediaElement> | undefined}
      >
        {children}
      </PlayerElement>
    );
    return (
      <>
        <WidgetStyles sheets={mediaSheets} unstyled={unstyled} nonce={styleNonce} />
        {isCustom ? (
          <div
            {...look}
            ref={frame}
            data-cl-part="video-frame"
            style={{ width: attributes.width, ...style }}
          >
            {player}
          </div>
        ) : (
          player
        )}
      </>
    );
  },
);
