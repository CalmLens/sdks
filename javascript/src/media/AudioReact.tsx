import { type AudioHTMLAttributes, type CSSProperties, forwardRef, useRef } from "react";
import { type AudioOptions, getAudioView } from "../ui/Audio";
import { mergeIcons } from "../ui/Icons";
import { useCalmLensContext } from "../ui/ReactContext";
import { audioSheets } from "../ui/ReactStyleSheets";
import { WidgetStyles } from "../ui/ReactStyles";
import { StyledWaveform } from "../waveform/Styled";
import { PlayerElement } from "./ReactParts";

export type CalmLensAudioProps = AudioOptions &
  Omit<AudioHTMLAttributes<HTMLAudioElement>, keyof AudioOptions> & {
    /** On the element around the waveform and the `<audio>`. */
    className?: string;
    /** On the element around the waveform and the `<audio>`. */
    style?: CSSProperties;
    /** Leaves out the stylesheet, so you can style `[data-cl-widget="audio"]` yourself. */
    unstyled?: boolean;
    /** CSP nonce for hoisted widget `<style>` tags when not using `CalmLensProvider.styleNonce`. */
    styleNonce?: string;
  };

/**
 * Plays an audio asset: its adaptive (HLS) stream where there is one (natively on Safari and iOS,
 * elsewhere through hls.js, which loads only then), otherwise its rendered file. Its
 * waveform is its controls. `controls={false}` shows the waveform without the play button and times,
 * and `waveform={false}` the browser's own controls. Every other prop goes to the `<audio>`.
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
      locale: ownLocale,
      icons,
      viewerClaims,
      unstyled,
      styleNonce,
      className,
      style,
      controls = true,
      ...attributes
    } = props;
    const allMessages = ctx?.messages || messages ? { ...ctx?.messages, ...messages } : undefined;
    const claims =
      ctx?.viewerClaims || viewerClaims ? { ...ctx?.viewerClaims, ...viewerClaims } : undefined;
    const locale = ownLocale ?? ctx?.locale;
    const view = getAudioView({
      src,
      waveform,
      peaks,
      stream,
      captions,
      captionsLanguage,
      messages: allMessages,
      locale,
      viewerClaims: claims,
    });
    const media = useRef<HTMLMediaElement>(null);
    return (
      <>
        <WidgetStyles sheets={audioSheets} unstyled={unstyled} nonce={styleNonce} />
        <div className={className} style={style} data-cl-widget="audio">
          {waveform !== false && (
            <StyledWaveform
              media={media}
              src={src}
              peaks={peaks}
              viewerClaims={claims}
              messages={allMessages}
              locale={locale}
              icons={mergeIcons(ctx?.icons, icons)}
              label={attributes["aria-label"]}
              trackOnly={!controls}
              theme={null}
              unstyled
            />
          )}
          <PlayerElement
            {...attributes}
            ref={(element) => {
              media.current = element;
              if (typeof ref === "function") ref(element);
              else if (ref) ref.current = element;
            }}
            view={view}
            controls={controls && waveform === false}
          />
        </div>
      </>
    );
  },
);
