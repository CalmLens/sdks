"use client";
// `CalmLensImage`, `CalmLensVideo` and `CalmLensMediaPicker` for React. The image and video render
// on the server too; the picker mounts the shared widget from `calmlens/ui` once in the page.

import {
  type CSSProperties,
  type HTMLAttributes,
  type ImgHTMLAttributes,
  type Ref,
  type SyntheticEvent,
  useEffect,
  useImperativeHandle,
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
import {
  createMediaPicker,
  MEDIA_PICKER_OPTION_NAMES,
  type MediaPicker,
  type MediaPickerOptions,
} from "../ui/picker/Widget";
import { mediaSheets, pickerSheets, WidgetStyles } from "../ui/ReactStyles";
import { renderPickerPreview } from "../ui/ServerPreview";
import { getVideoView, type VideoOptions } from "../ui/Video";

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
    /** Leaves out the stylesheet, so you can style `.calmlens-image` yourself. */
    unstyled?: boolean;
    ref?: Ref<HTMLImageElement>;
  };

/**
 * A responsive image for an asset URL: `srcset` at several widths through the CDN's transforms,
 * lazy loading and a blurred placeholder while it loads. It needs no request before the image's
 * own, so it renders on the server.
 */
export function CalmLensImage(props: CalmLensImageProps) {
  const options: Record<string, unknown> = {};
  const rest: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(props)) {
    (IMAGE_OPTION_NAMES.has(name) ? options : rest)[name] = value;
  }
  const { unstyled, className, style, onLoad, ref, ...attributes } = rest as Omit<
    CalmLensImageProps,
    keyof ImageOptions
  >;
  const view = getImageView(options as unknown as ImageOptions);
  const image = useRef<HTMLImageElement>(null);
  useImperativeHandle(ref, () => image.current!, []);
  // An image that loaded before hydration fires no `load` for React.
  useEffect(() => {
    const current = image.current;
    if (current?.complete && current.naturalWidth > 0) current.dataset.loaded = "";
  }, [view.src]);
  return (
    <>
      <WidgetStyles sheets={mediaSheets} unstyled={unstyled} />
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
        className={className ? `calmlens-image ${className}` : "calmlens-image"}
        style={
          view.placeholderUrl
            ? ({
                ...style,
                [IMAGE_PLACEHOLDER_PROPERTY]: placeholderCssValue(view.placeholderUrl),
              } as CSSProperties)
            : style
        }
        onLoad={(event: SyntheticEvent<HTMLImageElement>) => {
          event.currentTarget.dataset.loaded = "";
          onLoad?.(event);
        }}
      />
    </>
  );
}

const VIDEO_OPTION_NAMES = new Set<string>([
  "src",
  "poster",
  "stream",
  "lens",
  "captions",
  "messages",
  "viewerClaims",
]);

export type CalmLensVideoProps = VideoOptions &
  Omit<VideoHTMLAttributes<HTMLVideoElement>, keyof VideoOptions> & {
    unstyled?: boolean;
    ref?: Ref<HTMLVideoElement>;
  };

/**
 * Plays a video asset: its adaptive (HLS) stream where there is one (natively on Safari and iOS,
 * elsewhere through hls.js, which loads only then), otherwise its rendered file, with its preview
 * still as the poster. Every other prop goes to the `<video>`; `controls` defaults to `true`.
 */
export function CalmLensVideo(props: CalmLensVideoProps) {
  const options: Record<string, unknown> = {};
  const rest: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(props)) {
    (VIDEO_OPTION_NAMES.has(name) ? options : rest)[name] = value;
  }
  const {
    unstyled,
    className,
    ref,
    controls = true,
    onError,
    children,
    ...attributes
  } = rest as Omit<CalmLensVideoProps, keyof VideoOptions>;
  const view = getVideoView(options as unknown as VideoOptions);
  const video = useRef<HTMLVideoElement>(null);
  useImperativeHandle(ref, () => video.current!, []);
  const streams = useRef<MediaStreamPlayer>(undefined);
  streams.current ??= new MediaStreamPlayer(() => false);
  useEffect(() => {
    streams.current!.update(video.current, view);
  });
  useEffect(() => () => streams.current?.stop(), []);
  return (
    <>
      <WidgetStyles sheets={mediaSheets} unstyled={unstyled} />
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
        className={className ? `calmlens-video ${className}` : "calmlens-video"}
        onError={(event) => {
          if (!streams.current?.recover(event.currentTarget)) onError?.(event);
        }}
      >
        {children}
        {view.captions && (
          <track kind="captions" src={view.captions.src} label={view.captions.label} default />
        )}
      </video>
    </>
  );
}

export type CalmLensMediaPickerProps = MediaPickerOptions &
  Omit<HTMLAttributes<HTMLDivElement>, "children" | "onSelect"> & {
    unstyled?: boolean;
    className?: string;
    style?: CSSProperties;
  };

const PICKER_OPTION_NAMES: ReadonlySet<string> = new Set(MEDIA_PICKER_OPTION_NAMES);

/**
 * Lists a site's folders and assets for your users to choose one or several, with search, and
 * calls `onSelect` with each chosen asset's ID and URL. It needs a picker token from your server:
 * `token`, `getToken` or `tokenUrl`.
 */
export function CalmLensMediaPicker(props: CalmLensMediaPickerProps) {
  const options: Record<string, unknown> = {};
  const rest: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(props)) {
    (PICKER_OPTION_NAMES.has(name) ? options : rest)[name] = value;
  }
  const { unstyled, className, ...attributes } = rest as Omit<
    CalmLensMediaPickerProps,
    keyof MediaPickerOptions
  >;
  const root = useRef<HTMLDivElement>(null);
  const picker = useRef<MediaPicker>(undefined);
  const skipFirstUpdate = useRef(true);
  const latest = useRef(options as unknown as MediaPickerOptions);
  // Freeze the initial HTML. The mounted widget owns subsequent updates.
  const [preview] = useState(() => renderPickerPreview(latest.current));
  latest.current = options as unknown as MediaPickerOptions;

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
      <WidgetStyles sheets={pickerSheets} unstyled={unstyled} />
      <div
        {...attributes}
        ref={root}
        dangerouslySetInnerHTML={{ __html: preview }}
        className={className ? `calmlens-picker ${className}` : "calmlens-picker"}
      />
    </>
  );
}
