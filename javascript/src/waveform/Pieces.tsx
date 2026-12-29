"use client";

// The waveform's pieces, for a layout of your own: `CalmLensWaveform.Root` and what goes in it.
import { createTimelinePieces, type TimelineAction } from "../timeline/Pieces";
import { waveformSheets } from "../ui/ReactStyleSheets";
import {
  createWaveform,
  waveformPieces as preview,
  WAVEFORM_OPTION_NAMES,
  type WaveformOptions,
  type WaveformWidget,
  type WaveformWidgetState,
} from "../ui/waveform/Widget";

type State = WaveformWidgetState;

export type UseCalmLensWaveformResult = State & Pick<WaveformWidget, TimelineAction>;

const created = /* @__PURE__ */ (() =>
  createTimelinePieces<WaveformOptions, State>({
    name: "waveform",
    component: "CalmLensWaveform",
    optionNames: WAVEFORM_OPTION_NAMES,
    create: createWaveform,
    preview,
    sheets: waveformSheets,
    provide: ({ viewerClaims, messages }) => ({ viewerClaims, messages }),
  }))();

export const waveformPieces = /* @__PURE__ */ (() => created.pieces)();

/**
 * What the waveform around it shows, and what can be done with it, for elements of your own. Use it
 * inside `CalmLensWaveform.Root`.
 */
export const useCalmLensWaveform = (): UseCalmLensWaveformResult =>
  created.useWidget("useCalmLensWaveform");
