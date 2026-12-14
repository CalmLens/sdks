"use client";
// `CalmLensImage`, `CalmLensVideo` and `CalmLensMediaPicker` for React. The image and video render
// on the server too; the picker mounts the shared widget from `calmlens/ui` once in the page.

import {
  type CSSProperties,
  forwardRef,
  type HTMLAttributes,
  type ImgHTMLAttributes,
  type SyntheticEvent,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type VideoHTMLAttributes,
} from "react";
import { mergeIcons } from "../ui/Icons";
import {
  getImageView,
  IMAGE_PLACEHOLDER_PROPERTY,
  type ImageOptions,
  placeholderCssValue,
} from "../ui/Image";
import { MediaStreamPlayer } from "../ui/MediaStream";
import type { PickedAsset } from "../ui/picker/Api";
import {
  createMediaPicker,
  MEDIA_PICKER_OPTION_NAMES,
  type MediaPicker,
  type MediaPickerOptions,
} from "../ui/picker/Widget";
import { mediaSheets, pickerSheets, WidgetStyles } from "../ui/ReactStyles";
import { useCalmLensContext } from "../ui/ReactUpload";
import { renderPickerPreview } from "../ui/ServerPreview";
import { getVideoView, type VideoOptions } from "../ui/Video";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

const IMAGE_OPTION_NAMES = new Set<string>([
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
export const CalmLensImage = forwardRef<HTMLImageElement, CalmLensImageProps>(
  function CalmLensImage(props, ref) {
    const ctx = useCalmLensContext();
    const options: Record<string, unknown> = {};
    const rest: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(props)) {
      (IMAGE_OPTION_NAMES.has(name) ? options : rest)[name] = value;
    }
    const { unstyled, styleNonce, className, style, onLoad, ...attributes } = rest as Omit<
      CalmLensImageProps,
      keyof ImageOptions
    >;
    const rawOptions = options as unknown as ImageOptions;
    const effectiveOptions: ImageOptions = {
      ...rawOptions,
      viewerClaims:
        ctx?.viewerClaims || rawOptions.viewerClaims
          ? { ...ctx?.viewerClaims, ...rawOptions.viewerClaims }
          : undefined,
    };
    const view = getImageView(effectiveOptions);
    const image = useRef<HTMLImageElement>(null);
    useImperativeHandle(ref, () => image.current!, []);
    // An image that loaded before hydration fires no `load` for React; reset loaded state when src changes.
    useEffect(() => {
      const current = image.current;
      if (!current) return;
      if (current.complete && current.naturalWidth > 0) current.dataset.clLoaded = "";
      else delete current.dataset.clLoaded;
    }, [view.src]);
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
            event.currentTarget.dataset.clLoaded = "";
            onLoad?.(event);
          }}
        />
      </>
    );
  },
);

const VIDEO_OPTION_NAMES = new Set<string>([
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
export const CalmLensVideo = forwardRef<HTMLVideoElement, CalmLensVideoProps>(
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

export interface CalmLensMediaPickerHandle {
  readonly element: HTMLDivElement | null;
  readonly selected: readonly PickedAsset[];
  clearSelection(): void;
}

export type CalmLensMediaPickerProps = MediaPickerOptions &
  Omit<HTMLAttributes<HTMLDivElement>, "children" | "onSelect"> & {
    unstyled?: boolean;
    /** CSP nonce for hoisted widget `<style>` tags when not using `CalmLensProvider.styleNonce`. */
    styleNonce?: string;
    className?: string;
    style?: CSSProperties;
  };

const PICKER_OPTION_NAMES: ReadonlySet<string> = new Set(MEDIA_PICKER_OPTION_NAMES);

/**
 * Lists a site's folders and assets for your users to choose one or several, with search, and
 * calls `onSelect` with each chosen asset's ID and URL. It needs a picker token from your server:
 * `token`, `getToken` or `tokenUrl`.
 */
export const CalmLensMediaPicker = forwardRef<CalmLensMediaPickerHandle, CalmLensMediaPickerProps>(
  function CalmLensMediaPicker(props, ref) {
    const ctx = useCalmLensContext();
    const options: Record<string, unknown> = {};
    const rest: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(props)) {
      (PICKER_OPTION_NAMES.has(name) ? options : rest)[name] = value;
    }
    const { unstyled, styleNonce, className, ...attributes } = rest as Omit<
      CalmLensMediaPickerProps,
      keyof MediaPickerOptions
    >;
    const rawOptions = options as unknown as MediaPickerOptions;
    const effectiveOptions: MediaPickerOptions = {
      ...rawOptions,
      baseUrl: rawOptions.baseUrl ?? ctx?.baseUrl,
      theme: rawOptions.theme !== undefined ? rawOptions.theme : ctx?.theme,
      icons: mergeIcons(ctx?.icons, rawOptions.icons),
    };

    const root = useRef<HTMLDivElement>(null);
    const picker = useRef<MediaPicker>(undefined);
    const skipFirstUpdate = useRef(true);
    const latest = useRef(effectiveOptions);
    // Freeze the initial HTML. The mounted widget owns subsequent updates.
    const [preview] = useState(() => renderPickerPreview(effectiveOptions));

    useImperativeHandle(
      ref,
      () => ({
        get element() {
          return root.current;
        },
        get selected() {
          return picker.current?.selected ?? [];
        },
        clearSelection() {
          picker.current?.clearSelection();
        },
      }),
      [],
    );

    useIsomorphicLayoutEffect(() => {
      latest.current = effectiveOptions;
    });

    useEffect(() => {
      skipFirstUpdate.current = true;
      const mounted = createMediaPicker(root.current!, latest.current);
      picker.current = mounted;
      return () => {
        mounted.destroy();
        picker.current = undefined;
      };
    }, []);
    useEffect(() => {
      if (skipFirstUpdate.current) {
        skipFirstUpdate.current = false;
        return;
      }
      picker.current?.update(latest.current);
    });

    return (
      <>
        <WidgetStyles sheets={pickerSheets} unstyled={unstyled} nonce={styleNonce} />
        <div
          {...attributes}
          ref={root}
          dangerouslySetInnerHTML={{ __html: preview }}
          className={className}
          data-cl-widget="picker"
        />
      </>
    );
  },
);
