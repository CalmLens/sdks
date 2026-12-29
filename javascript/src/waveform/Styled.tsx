"use client";

import { waveformSheets } from "../ui/ReactStyleSheets";
import { createWidgetComponent } from "../ui/ReactWidget";
import { timelineRoot } from "../ui/timeline/Timeline";
import {
  createWaveform,
  renderWaveformPreview,
  WAVEFORM_OPTION_NAMES,
  type WaveformOptions,
  type WaveformWidget,
} from "../ui/waveform/Widget";

/** The waveform with its own layout, for widgets that show one and need none of its pieces. */
export const StyledWaveform = /* @__PURE__ */ createWidgetComponent<
  WaveformOptions,
  WaveformWidget,
  "play" | "pause"
>({
  name: "waveform",
  displayName: "CalmLensWaveform",
  optionNames: WAVEFORM_OPTION_NAMES,
  create: createWaveform,
  methods: ["play", "pause"],
  sheets: waveformSheets,
  provide: ({ viewerClaims, messages }) => ({ viewerClaims, messages }),
  preview: renderWaveformPreview,
  attributes: timelineRoot,
});
