// Audio's waveform, which is also its controls. Every binding mounts this one.

import { appendAssetLocation, assetUrlOf, getAssetInfo } from "../../client/CalmLensCdn";
import type { ViewerClaims } from "../../client/CalmLensTypes";
import { type Child, type Draw, pageDraw } from "../Dom";
import { effectiveClaims } from "../Image";
import {
  TIMELINE_OPTION_NAMES,
  Timeline,
  type TimelineOptions,
  type TimelineWidget,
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

export type WaveformWidget = TimelineWidget<WaveformOptions>;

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
const drawStill = (draw: Draw, { src, peaks, viewerClaims }: WaveformOptions) =>
  src &&
  peaks?.length === 0 &&
  draw.el("img", {
    "data-cl-part": "waveform-image",
    src: appendAssetLocation(assetUrlOf(src), {
      resource: "preview",
      viewerClaims: effectiveClaims(src, viewerClaims),
    }),
    alt: "",
  });

const shape = (draw: Draw, options: WaveformOptions): Child[] => {
  const { peaks } = options;
  return [
    drawStill(draw, options),
    drawShape(draw, peaks ?? [], false),
    drawShape(draw, peaks ?? [], true),
  ];
};

const preview = /* @__PURE__ */ timelinePreview("waveform", shape);

/** The waveform as it first shows, for a server to send. */
export const renderWaveformPreview = (options: WaveformOptions): string => preview.html(options);
/** The attributes on the waveform's own element, for a server to send. */
export const waveformServerRoot = (options: WaveformOptions) => preview.root(options);
/** The waveform in an element of its own, for another widget to mount it on. */
export const drawWaveformWidget = (draw: Draw, options: WaveformOptions) =>
  preview.widget(draw, options);

class Waveform extends Timeline<WaveformOptions> {
  /** The peaks read from `src`. */
  #loaded: { key: string; peaks?: readonly number[]; duration?: number } | undefined;
  #loading: AbortController | undefined;

  override destroy(): void {
    this.#loading?.abort();
    super.destroy();
  }

  get #peaks(): readonly number[] | undefined {
    return this.options.peaks ?? this.#loaded?.peaks;
  }

  protected override art(): Child[] {
    const { src, viewerClaims } = this.options;
    return shape(pageDraw, { peaks: this.#peaks, src, viewerClaims });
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
export const createWaveform = (root: HTMLElement, options: WaveformOptions): WaveformWidget =>
  new Waveform(root, "waveform", options).mount();
