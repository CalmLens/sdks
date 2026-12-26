import { CalmLensWaveform, type TimelineRange } from "calmlens/react";
import { useRef } from "react";

// Plays the part between the handles. Save the range, and pass it back.
export function ClipTrimmer({
  src,
  title,
  range,
  onChange,
}: {
  src: string;
  title: string;
  range: TimelineRange;
  onChange: (range: TimelineRange) => void;
}) {
  const player = useRef<HTMLAudioElement>(null);
  return (
    <>
      <audio ref={player} src={`${src}/rendered`} preload="metadata" />
      <CalmLensWaveform
        media={player}
        src={src}
        label={title}
        range={range}
        onRangeChange={onChange}
      />
    </>
  );
}
