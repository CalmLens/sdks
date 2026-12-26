import { type AudioHTMLAttributes, type CSSProperties, forwardRef, useRef } from "react";
import { getPlayedPercent } from "../ui/Asset";
import { type AudioOptions, getAudioView } from "../ui/Audio";
import { useCalmLensContext } from "../ui/ReactContext";
import { audioSheets } from "../ui/ReactStyleSheets";
import { WidgetStyles } from "../ui/ReactStyles";
import { PlayerElement, useIsomorphicLayoutEffect, Waveform } from "./ReactParts";

export type CalmLensAudioProps = AudioOptions &
  Omit<AudioHTMLAttributes<HTMLAudioElement>, keyof AudioOptions> & {
    /** On the element around the waveform and the player. */
    className?: string;
    /** On the element around the waveform and the player. */
    style?: CSSProperties;
    /** Leaves out the stylesheet, so you can style `[data-cl-widget="audio"]` yourself. */
    unstyled?: boolean;
    /** CSP nonce for hoisted widget `<style>` tags when not using `CalmLensProvider.styleNonce`. */
    styleNonce?: string;
  };

/**
 * Plays an audio asset: its adaptive (HLS) stream where there is one (natively on Safari and iOS,
 * elsewhere through hls.js, which loads only then), otherwise its rendered file, below its
 * waveform. Every other prop goes to the `<audio>`; `controls` defaults to `true`.
 */
export const CalmLensAudio = /* @__PURE__ */ forwardRef<HTMLAudioElement, CalmLensAudioProps>(
  function CalmLensAudio(props, ref) {
    const ctx = useCalmLensContext();
    const {
      src,
      waveform,
      peaks,
      stream,
      captions,
      captionsLanguage,
      messages,
      viewerClaims,
      unstyled,
      styleNonce,
      className,
      style,
      controls = true,
      onTimeUpdate,
      ...attributes
    } = props;
    const view = getAudioView({
      src,
      waveform,
      peaks,
      stream,
      captions,
      captionsLanguage,
      messages: ctx?.messages || messages ? { ...ctx?.messages, ...messages } : undefined,
      viewerClaims:
        ctx?.viewerClaims || viewerClaims ? { ...ctx?.viewerClaims, ...viewerClaims } : undefined,
    });
    const media = useRef<HTMLMediaElement>(null);
    const progress = useRef<HTMLDivElement>(null);
    useIsomorphicLayoutEffect(() => {
      progress.current?.style.setProperty("--calmlens-played", "0%");
    }, [view.src]);
    return (
      <>
        <WidgetStyles sheets={audioSheets} unstyled={unstyled} nonce={styleNonce} />
        <div className={className} style={style} data-cl-widget="audio">
          <Waveform view={view} media={media} progressRef={progress} />
          <PlayerElement
            {...attributes}
            ref={(element) => {
              media.current = element;
              if (typeof ref === "function") ref(element);
              else if (ref) ref.current = element;
            }}
            view={view}
            controls={controls}
            onTimeUpdate={(event) => {
              progress.current?.style.setProperty(
                "--calmlens-played",
                `${getPlayedPercent(event.currentTarget)}%`,
              );
              onTimeUpdate?.(event);
            }}
          />
        </div>
      </>
    );
  },
);
