// Audio's waveform, which is also its controls. Every binding mounts this one.

import { appendAssetLocation, assetUrlOf, getAssetInfo } from "../../client/CalmLensCdn";
import type { ViewerClaims } from "../../client/CalmLensTypes";
import type { Child, Draw } from "../Dom";
import { effectiveClaims } from "../Image";
import type { PiecesPreview } from "../MountedWidget";
import type { PieceLayout } from "../Pieces";
import { eventAttributes } from "../TemplateDraw";
import {
  TIMELINE_OPTION_NAMES,
  Timeline,
  type TimelineOptions,
  type TimelineWidget,
  type TimelineWidgetState,
  timelinePreview,
} from "../timeline/Timeline";
import { SEGMENT_PITCH, SHAPE_HEIGHT, shapePath, WAVEFORM_SIZES } from "./Shape";

export interface WaveformOptions extends TimelineOptions {
  /** The peaks to draw, from 0 to 1 and evenly spaced: `content.rendered.peaks` of `getAssetInfo`. */
  peaks?: readonly number[] | null;
  /** The asset URL to read the peaks from, when you have no `peaks` to give. */
  src?: string;
  /** The viewer's region and age confirmation, for reading `src`. */
  viewerClaims?: ViewerClaims;
}

export const WAVEFORM_OPTION_NAMES = [
  ...TIMELINE_OPTION_NAMES,
  "peaks",
  "src",
  "viewerClaims",
] as const satisfies readonly (keyof WaveformOptions)[];

/** What the waveform shows, for a layout of your own. */
export interface WaveformWidgetState extends TimelineWidgetState {
  /** How loud the audio is along its length, from 0 to 1. Empty until they're read from `src`. */
  peaks: readonly number[];
}

export type WaveformWidget = TimelineWidget<WaveformOptions, WaveformWidgetState>;

const NO_PEAKS: readonly number[] = [];

const drawShape = (draw: Draw, peaks: readonly number[], played: boolean) =>
  draw.el(
    "div",
    {
      "data-cl-part": "waveform-shape",
      "data-cl-art": true,
      "data-cl-played": played,
      "aria-hidden": "true",
    },
    WAVEFORM_SIZES.map((count) =>
      draw.svg(
        {
          "data-cl-size": count,
          viewBox: `0 0 ${count * SEGMENT_PITCH} ${SHAPE_HEIGHT}`,
          preserveAspectRatio: "none",
        },
        shapePath(peaks, count),
      ),
    ),
  );

/** The preview still, for an asset that has no peaks: ones processed before there were any. */
const drawStill = (
  draw: Draw,
  { src, peaks, viewerClaims }: WaveformOptions,
  events?: Record<string, () => void>,
) =>
  src &&
  peaks?.length === 0 &&
  draw.el("img", {
    "data-cl-part": "waveform-image",
    src: appendAssetLocation(assetUrlOf(src), {
      resource: "preview",
      viewerClaims: effectiveClaims(src, viewerClaims),
    }),
    alt: "",
    ...eventAttributes(events),
  });

const shape = (
  draw: Draw,
  options: WaveformOptions,
  stillEvents?: Record<string, () => void>,
): Child[] => {
  const peaks = options.peaks ?? NO_PEAKS;
  return [
    drawStill(draw, options, stillEvents),
    drawShape(draw, peaks, false),
    drawShape(draw, peaks, true),
  ];
};

const preview = /* @__PURE__ */ timelinePreview<WaveformOptions>("waveform", (draw, options) =>
  shape(draw, options),
);

/** The waveform as it first shows, for a server to send. */
export const renderWaveformPreview = (options: WaveformOptions): string => preview.html(options);
/** The attributes on the waveform's own element, for a server to send. */
export const waveformServerRoot = (options: WaveformOptions) => preview.root(options);
/** The waveform in an element of its own, for another widget to mount it on. */
export const drawWaveformWidget = (draw: Draw, options: WaveformOptions) =>
  preview.widget(draw, options);
/** The waveform's parts as they first show, for a layout of the app's own. */
export const waveformPieces = (options: WaveformOptions): PiecesPreview<WaveformWidgetState> => {
  const { templates, state } = preview.pieces(options);
  return { templates, state: { ...state, peaks: options.peaks ?? NO_PEAKS } };
};

class Waveform extends Timeline<WaveformOptions, WaveformWidgetState> {
  /** The peaks read from `src`. */
  #loaded: { key: string; peaks?: readonly number[]; duration?: number } | undefined;
  #loading: AbortController | undefined;
  /** The asset whose still couldn't be shown in a layout of the app's own. */
  #failedStill: string | undefined;

  override destroy(): void {
    this.#loading?.abort();
    super.destroy();
  }

  get #peaks(): readonly number[] | undefined {
    return this.options.peaks ?? this.#loaded?.peaks;
  }

  protected override snapshot(state: TimelineWidgetState): WaveformWidgetState {
    return { ...state, peaks: this.#peaks ?? NO_PEAKS };
  }

  protected override art(draw: Draw): Child[] {
    const { src, viewerClaims } = this.options;
    const options = { peaks: this.#peaks, src, viewerClaims };
    if (!this.layout) return shape(draw, options);
    if (src === this.#failedStill) options.src = undefined;
    return shape(draw, options, {
      error: () => {
        this.#failedStill = src;
        this.redraw();
      },
    });
  }

  protected override artKey(): unknown {
    return [this.#peaks, this.options.src];
  }

  protected override get knownDuration(): number | undefined {
    return this.#loaded?.duration;
  }

  protected override drawn(track: HTMLElement): void {
    if (this.#loaded?.peaks?.length) track.setAttribute("data-cl-arrived", "");
    // Without the still, it's a plain line.
    const still = track.querySelector("img");
    still?.addEventListener("error", () => still.remove());
  }

  /** Reads the peaks from the asset's info, when none were given. */
  protected override load(): void {
    const { src, peaks, viewerClaims } = this.options;
    const key = src && !peaks ? JSON.stringify([src, viewerClaims]) : undefined;
    if (key === this.#loaded?.key) return;
    this.#loading?.abort();
    this.#loaded = undefined;
    if (!key || !src) return;
    const loading = new AbortController();
    this.#loading = loading;
    this.#loaded = { key };
    getAssetInfo(src, { viewerClaims, signal: loading.signal }).then(
      ({ content }) => {
        if (loading.signal.aborted) return;
        const rendered = content?.rendered;
        this.#loaded = {
          key,
          peaks: (rendered && "peaks" in rendered && rendered.peaks) || [],
          duration: content?.durationSeconds ?? undefined,
        };
        this.redraw();
      },
      // It still plays and seeks, along a plain line.
      () => {},
    );
  }
}

/** Makes an element audio's waveform and its controls. */
export const createWaveform = (
  root: HTMLElement,
  options: WaveformOptions,
  layout?: PieceLayout,
): WaveformWidget => new Waveform(root, "waveform", options, layout).mount();
