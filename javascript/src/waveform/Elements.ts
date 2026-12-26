import { type AttachableWidget, createElementWidget } from "../ui/Attach";
import { createWidgetElement } from "../ui/ElementWidget";
import { TIMELINE_ATTRIBUTES } from "../ui/timeline/Timeline";
import {
  createWaveform,
  renderWaveformPreview,
  WAVEFORM_OPTION_NAMES,
  type WaveformOptions,
  type WaveformWidget,
  waveformServerRoot,
} from "../ui/waveform/Widget";

/**
 * `<calmlens-waveform media="episode">`. Audio's waveform, which is also its controls: it plays,
 * seeks and shows the time of the `<audio>` whose `id` is in `media`. Set its options as
 * properties, or as attributes for text, numbers and switches.
 */
export const CalmLensWaveformElement = /* @__PURE__ */ createWidgetElement<
  WaveformOptions,
  WaveformWidget,
  "play" | "pause"
>({
  optionNames: WAVEFORM_OPTION_NAMES,
  attributes: { ...TIMELINE_ATTRIBUTES, src: "text" },
  create: createWaveform,
  methods: ["play", "pause"],
});
export type CalmLensWaveformElement = InstanceType<typeof CalmLensWaveformElement>;

/** Audio's waveform and controls, for `attach`. */
export const waveformWidget: AttachableWidget<WaveformOptions, CalmLensWaveformElement> =
  /* @__PURE__ */ createElementWidget({
    name: "waveform",
    element: CalmLensWaveformElement,
    optionNames: WAVEFORM_OPTION_NAMES,
    preview: renderWaveformPreview,
    root: waveformServerRoot,
  });
