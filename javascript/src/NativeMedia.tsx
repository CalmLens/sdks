import { useState } from "react";
import {
  Image,
  type ImageProps,
  Linking,
  PixelRatio,
  Pressable,
  type StyleProp,
  Text,
  View,
  type ViewStyle,
} from "react-native";
import type { MediaPlayerSource } from "./react-native";
import { DEFAULT_IMAGE_WIDTHS, type MediaPlayback } from "./ui/Asset";
import { getImageView, type ImageOptions } from "./ui/Image";
import { resolveMessages } from "./ui/Messages";
import { getVideoView, type VideoOptions } from "./ui/Video";

export type CalmLensImageProps = Omit<ImageOptions, "sizes" | "fetchPriority" | "eager"> &
  Pick<ImageProps, "style" | "resizeMode" | "onLoad" | "onError">;

/** Choose a CDN rendition from the measured layout width and the device's pixel ratio. */
export function CalmLensImage(props: CalmLensImageProps) {
  const [pixels, measure] = useState(0);
  const widths = (props.widths ?? DEFAULT_IMAGE_WIDTHS)
    .filter((n) => Number.isSafeInteger(n) && n > 0)
    .sort((a, b) => a - b);
  const chosen = widths.find((n) => n >= pixels) ?? widths.at(-1);
  const view = getImageView({
    ...props,
    widths: chosen && (props.widths || !props.width || chosen < props.width) ? [chosen] : [],
  });
  return (
    <Image
      accessibilityLabel={props.alt}
      source={pixels ? { uri: view.src } : undefined}
      defaultSource={view.placeholderUrl ? { uri: view.placeholderUrl } : undefined}
      style={[
        {
          width: "100%",
          aspectRatio: props.width && props.height ? props.width / props.height : 1,
        },
        props.style,
      ]}
      onLayout={(event) =>
        measure(PixelRatio.getPixelSizeForLayoutSize(event.nativeEvent.layout.width))
      }
      onLoad={props.onLoad}
      onError={props.onError}
      resizeMode={props.resizeMode ?? "contain"}
    />
  );
}

export type CalmLensVideoProps = VideoOptions &
  Partial<
    Pick<
      MediaPlayerSource,
      | "alt"
      | "muted"
      | "loop"
      | "controls"
      | "autoPlay"
      | "onPlay"
      | "onEnded"
      | "onTimeUpdate"
      | "onLoad"
      | "onError"
    >
  > & {
    style?: StyleProp<ViewStyle>;
    renderPlayer?: (source: MediaPlayerSource) => React.ReactNode;
  };

/** Try HLS first, retaining playback position if the player needs the rendered file. */
export function CalmLensVideo(props: CalmLensVideoProps) {
  const video = getVideoView(props);
  const [fallback, setFallback] = useState<{ src: string; playback?: MediaPlayback }>();
  const stream = fallback?.src === video.src ? undefined : video.stream;
  const m = resolveMessages(props.messages);
  return (
    <View style={props.style}>
      {props.renderPlayer ? (
        props.renderPlayer({
          kind: "video",
          src: stream ?? video.src,
          streaming: !!stream,
          poster: video.poster,
          alt: props.alt ?? "",
          captions: video.captions,
          muted: props.muted,
          controls: props.controls ?? true,
          autoPlay: props.autoPlay,
          loop: props.loop,
          resumeFrom: fallback?.src === video.src ? fallback.playback : undefined,
          onError: (playback) => {
            if (stream) setFallback({ src: video.src, playback });
            else props.onError?.(playback);
          },
          onLoad: () => props.onLoad?.(),
          onPlay: props.onPlay,
          onEnded: props.onEnded,
          onTimeUpdate: props.onTimeUpdate,
        })
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={props.alt || m.play}
          onPress={() => void Linking.openURL(video.src)}
        >
          {video.poster && (
            <Image source={{ uri: video.poster }} style={{ width: "100%", aspectRatio: 16 / 9 }} />
          )}
          <Text>{m.play}</Text>
        </Pressable>
      )}
    </View>
  );
}
