"use client";

import type { WidgetProps } from "../ui/ReactWidget";
import type { WaveformOptions, WaveformWidget } from "../ui/waveform/Widget";
import { waveformPieces } from "./Pieces";
import { StyledWaveform } from "./Styled";

export type CalmLensWaveformHandle = Pick<WaveformWidget, "play" | "pause">;
export type CalmLensWaveformProps = WidgetProps<WaveformOptions>;

/**
 * Audio's waveform, which is also its controls: press play, click or drag along it to seek, or use
 * the arrow keys. It controls the `<audio>` or `<video>` in `media`, or your own player through
 * `currentTime`, `duration`, `playing`, `onSeek` and `onPlayingChange`. With `range` and
 * `onRangeChange` it has handles to trim with. `CalmLensAudio` plays an asset with one.
 *
 * For a layout of your own, put its pieces inside `CalmLensWaveform.Root`.
 */
export const CalmLensWaveform = /* @__PURE__ */ Object.assign(StyledWaveform, waveformPieces);

export { type UseCalmLensWaveformResult, useCalmLensWaveform } from "./Pieces";
