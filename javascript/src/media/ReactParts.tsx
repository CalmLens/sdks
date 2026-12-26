// The elements that show an asset's image, video and audio in React. `CalmLensImage`,
// `CalmLensVideo`, `CalmLensAudio` and `CalmLensAsset` all render these.

import {
  type AudioHTMLAttributes,
  type CSSProperties,
  forwardRef,
  type ImgHTMLAttributes,
  type RefObject,
  type SyntheticEvent,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type VideoHTMLAttributes,
} from "react";
import { getPeakHeights } from "../ui/Asset";
import { type AudioView, seekToClick } from "../ui/Audio";
import type { ImageView } from "../ui/Image";
import { MediaStreamPlayer } from "../ui/MediaStream";
import { adoptFailure, hasFailed, PendingImage } from "../ui/PendingImage";
import type { VideoView } from "../ui/Video";

export const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

type ImageElementProps = Omit<ImgHTMLAttributes<HTMLImageElement>, "src" | "srcSet"> & {
  view: ImageView;
  /** Whether it waits for an image that CalmLens can't serve yet. */
  waits?: boolean;
  /** It stopped waiting, as the image was refused. */
  onRefused?: () => void;
  "data-cl-part"?: string;
  "data-cl-widget"?: string;
};

/** The `<img>`. Its `onLoad` and `onError` are never those of what shows while it waits. */
export const ImageElement = /* @__PURE__ */ forwardRef<HTMLImageElement, ImageElementProps>(
  function ImageElement(
    { view, waits = true, onRefused, onLoad, onError, alt, ...attributes },
    ref,
  ) {
    const image = useRef<HTMLImageElement>(null);
    useImperativeHandle(ref, () => image.current!, []);
    const refused = useRef(onRefused);
    const viewRef = useRef(view);
    viewRef.current = view;
    const [pending] = useState(() => new PendingImage(() => refused.current?.()));
    useIsomorphicLayoutEffect(() => {
      refused.current = onRefused;
    });
    // An image that loaded before hydration fires no `load` for React; reset loaded state when src changes.
    useIsomorphicLayoutEffect(() => {
      const current = image.current;
      if (!current) return;
      if (current.complete && current.naturalWidth > 0) current.dataset.clLoaded = "";
      else {
        delete current.dataset.clLoaded;
        // Before the first paint
        if (waits) pending.begin(current, viewRef.current);
      }
      // One that failed before hydration fires no `error` either.
      if (waits && hasFailed(current)) pending.failed(current, viewRef.current);
      return () => pending.stop();
    }, [view.src, waits, pending]);
    return (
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
        alt={alt ?? ""}
        width={view.width}
        height={view.height}
        onLoad={(event) => {
          if (pending.waiting) return;
          event.currentTarget.dataset.clLoaded = "";
          onLoad?.(event);
        }}
        onError={(event) => {
          if (pending.waiting) return;
          if (waits) pending.failed(event.currentTarget, view);
          onError?.(event);
        }}
      />
    );
  },
);

type PlayerElementProps = Omit<
  VideoHTMLAttributes<HTMLMediaElement> & AudioHTMLAttributes<HTMLMediaElement>,
  "src" | "poster"
> & {
  view: VideoView | AudioView;
  /** The captions track's label, for a view without one. */
  captionsLabel?: string;
  /** The stream was refused; returns `true` if a fresh URL is on its way. */
  onRefused?: (media: HTMLMediaElement) => boolean;
  "data-cl-part"?: string;
  "data-cl-widget"?: string;
};

/** The `<video>` or `<audio>`. Its `onError` is never that of a stream the file then replaces. */
export const PlayerElement = /* @__PURE__ */ forwardRef<HTMLMediaElement, PlayerElementProps>(
  function PlayerElement(
    { view, captionsLabel, onRefused, onError, crossOrigin, children, ...attributes },
    ref,
  ) {
    const media = useRef<HTMLVideoElement>(null);
    useImperativeHandle(ref, () => media.current!, [view.kind]);
    const refused = useRef(onRefused);
    useIsomorphicLayoutEffect(() => {
      refused.current = onRefused;
    });
    const [streams] = useState(
      () => new MediaStreamPlayer((element) => refused.current?.(element) ?? false),
    );
    // A stream plays through the element, so it starts after the render.
    useEffect(() => streams.update(media.current, view));
    useEffect(() => () => streams.stop(), [streams]);
    const { captions } = view;
    const props = {
      preload: "metadata",
      ...attributes,
      ref: media,
      // A stream sets the element's source itself.
      src: view.stream ? undefined : view.src,
      // The captions come from the CDN, another origin: a track loads only through CORS.
      crossOrigin: captions ? ("anonymous" as const) : crossOrigin,
      onError: (event: SyntheticEvent<HTMLMediaElement>) => {
        if (!streams.recover(event.currentTarget)) onError?.(event);
      },
      children: (
        <>
          {children}
          {captions && (
            <track
              kind="captions"
              src={captions.src}
              srcLang={captions.language}
              label={captions.label ?? captionsLabel}
              default
            />
          )}
        </>
      ),
    };
    return view.kind === "video" ? (
      <video playsInline {...props} poster={view.poster} />
    ) : (
      <audio {...props} />
    );
  },
);

/** Audio's waveform: the preview still, with the played part of its peaks drawn over it. */
export const Waveform = ({
  view: { waveformUrl, peaks },
  media,
  progressRef,
}: {
  view: AudioView;
  media: RefObject<HTMLMediaElement | null>;
  progressRef: RefObject<HTMLDivElement | null>;
}) => {
  const image = useRef<HTMLImageElement>(null);
  const [failedUrl, setFailedUrl] = useState<string>();
  useEffect(() => {
    adoptFailure(image.current, () => setFailedUrl(waveformUrl));
  }, [waveformUrl]);
  const bars = useMemo(
    () =>
      peaks
        ? getPeakHeights(peaks).map((height, index) => (
            <span key={index} style={{ height: `${height}%` }} />
          ))
        : null,
    [peaks],
  );
  const url = waveformUrl === failedUrl ? undefined : waveformUrl;
  if (!url && !peaks) return null;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: pointer seek convenience on decorative waveform; native audio controls provide keyboard seek
    <div data-cl-part="asset-waveform" onClick={(event) => seekToClick(media.current, event)}>
      {url && (
        <img
          ref={image}
          data-cl-part="asset-wave"
          src={url}
          alt=""
          aria-hidden="true"
          onError={() => setFailedUrl(url)}
        />
      )}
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
