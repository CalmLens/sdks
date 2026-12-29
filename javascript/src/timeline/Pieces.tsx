"use client";

// The pieces waveforms and filmstrips share, for a layout of the app's own.
import type { PiecesPreview } from "../ui/MountedWidget";
import type { PieceLayout } from "../ui/Pieces";
import type { CalmLensContextValue } from "../ui/ReactContext";
import { createWidgetPieces } from "../ui/ReactPieces";
import type { StyleSheetEntry } from "../ui/ReactStyleTags";
import type { TimelineOptions, TimelineWidget, TimelineWidgetState } from "../ui/timeline/Timeline";

export type TimelineAction = "play" | "pause" | "seek" | "unmute";

export const createTimelinePieces = <
  O extends TimelineOptions,
  S extends TimelineWidgetState,
>(widget: {
  /** The widget's `data-cl-widget`. */
  name: string;
  component: string;
  optionNames: readonly (keyof O)[];
  create: (root: HTMLElement, options: O, layout: PieceLayout) => TimelineWidget<O, S>;
  preview: (options: O) => PiecesPreview<S>;
  sheets: readonly StyleSheetEntry[];
  provide: (context: CalmLensContextValue<File>) => Partial<O>;
}) => {
  const { Root, piece, useWidget } = createWidgetPieces<O, S, TimelineWidget<O, S>, TimelineAction>(
    { ...widget, actions: ["play", "pause", "seek", "unmute"] },
  );
  return {
    useWidget,
    pieces: {
      /** Runs it. It takes every option the finished widget does, and your layout. */
      Root,
      /** Plays and pauses. */
      Play: piece("play", "Play", "button"),
      /** What it shows along its length, to seek on, with the handles that trim `range`. */
      Track: piece("track", "Track", "div"),
      /** The position. */
      Time: piece("time", "Time", "span"),
      Duration: piece("duration", "Duration", "span"),
      /** Where `range` starts and ends. */
      RangeTime: piece("range-time", "RangeTime", "span"),
      /** Turns the sound on, while the media is muted. */
      Unmute: piece("unmute", "Unmute", "button"),
      /** That the media couldn't be played. */
      Error: piece("error", "Error", "span"),
    },
  };
};
