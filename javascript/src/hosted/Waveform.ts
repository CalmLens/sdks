import { renderWaveformPreview } from "../ui/ServerPreview";
import {
  createWaveform,
  WAVEFORM_OPTION_NAMES,
  type WaveformOptions,
  type WaveformWidget,
} from "../ui/waveform";
import { type HostedWidget, hostWidget, takeDefaults } from "./Hosted";

export type { WaveformOptions };
export type WaveformHandle = Pick<WaveformWidget, "play" | "pause">;

export const hostedWaveform: HostedWidget<WaveformOptions, WaveformHandle> =
  /* @__PURE__ */ hostWidget({
    name: "waveform",
    optionNames: WAVEFORM_OPTION_NAMES,
    methods: ["play", "pause"],
    withDefaults: /* @__PURE__ */ takeDefaults("viewerClaims", "messages", "theme"),
    preview: renderWaveformPreview,
    create: createWaveform,
  });
