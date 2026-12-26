import { timelineRoot } from "../ui/timeline/Timeline";
import { createWidgetComponent } from "../ui/VueWidget";
import {
  createWaveform,
  renderWaveformPreview,
  WAVEFORM_OPTION_NAMES,
  type WaveformOptions,
  type WaveformWidget,
} from "../ui/waveform/Widget";

/**
 * Audio's waveform, which is also its controls: press play, click or drag along it to seek, or use
 * the arrow keys. It controls the `<audio>` or `<video>` in `media`, or your own player through
 * `currentTime`, `duration`, `playing`, `onSeek` and `onPlayingChange`. With `range` and
 * `onRangeChange` it has handles to trim with. `CalmLensAudio` plays an asset with one.
 */
export const CalmLensWaveform = /* @__PURE__ */ createWidgetComponent<
  WaveformOptions,
  WaveformWidget,
  "play" | "pause"
>({
  name: "waveform",
  displayName: "CalmLensWaveform",
  optionNames: WAVEFORM_OPTION_NAMES,
  booleans: ["playing", "trackOnly", "disabled"],
  create: createWaveform,
  methods: ["play", "pause"],
  provide: ({ viewerClaims, messages }) => ({ viewerClaims, messages }),
  preview: renderWaveformPreview,
  attributes: timelineRoot,
});
