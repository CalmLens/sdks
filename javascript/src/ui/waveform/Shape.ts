// The waveform's shape: rounded segments of one width, as tall as the audio is loud. They are SVG
// lines, so a segment is as wide on a phone as on a wide screen, and no script draws them.

/** The segments at each size. The stylesheet shows the size that fits the waveform's width. */
export const WAVEFORM_SIZES = [28, 40, 58, 84, 120] as const;

/** From one segment to the next, and the height of the drawing, in its own units. */
export const SEGMENT_PITCH = 10;
export const SHAPE_HEIGHT = 100;
/** Above 1, so the difference between loud and quiet is easier to see. */
const CONTRAST = 1.4;

/** How loud the audio is at `count` points, from peaks of any number. */
const loudnessAt = (peaks: readonly number[], count: number): number[] => {
  const { length } = peaks;
  const at = (index: number) => Math.min(1, Math.max(0, peaks[index] || 0));
  return Array.from({ length: count }, (_, point) => {
    if (length < count) {
      const position = (point * Math.max(0, length - 1)) / (count - 1);
      const before = Math.floor(position);
      const from = at(before);
      return from + (at(Math.min(before + 1, length - 1)) - from) * (position - before);
    }
    const start = Math.floor((point * length) / count);
    const end = Math.floor(((point + 1) * length) / count);
    let loudest = 0;
    let total = 0;
    for (let index = start; index < end; index += 1) {
      loudest = Math.max(loudest, at(index));
      total += at(index);
    }
    // The average evens out a click, and the loudest keeps a beat.
    return (0.6 * total) / (end - start) + 0.4 * loudest;
  });
};

/** Each segment's height, from 0 to 1. The loudest is 1, however quiet the recording. */
export const segmentHeights = (peaks: readonly number[], count: number): number[] => {
  const loudness = loudnessAt(peaks, count);
  const loudest = Math.max(...loudness);
  // Next to nothing is a silence, not a quiet recording.
  if (loudest <= 0.01) return loudness.map(() => 0);
  return loudness.map((value) => (value / loudest) ** CONTRAST);
};

/** The segments at one size, as an SVG path of lines. A silent one is a dot. */
export const shapePath = (peaks: readonly number[], count: number): string =>
  segmentHeights(peaks, count)
    .map((height, index) => {
      const half = Math.round((height * SHAPE_HEIGHT) / 2);
      const middle = SHAPE_HEIGHT / 2;
      return `M${(index + 0.5) * SEGMENT_PITCH} ${middle - half}V${middle + half}`;
    })
    .join("");
