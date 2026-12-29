"use client";

// The filmstrip's pieces, for a layout of your own: `CalmLensFilmstrip.Root` and what goes in it.
import { createTimelinePieces, type TimelineAction } from "../timeline/Pieces";
import {
  createFilmstrip,
  FILMSTRIP_OPTION_NAMES,
  type FilmstripOptions,
  type FilmstripWidget,
  filmstripPieces as preview,
} from "../ui/filmstrip/Widget";
import { filmstripSheets } from "../ui/ReactStyleSheets";
import type { TimelineWidgetState } from "../ui/timeline/Timeline";

type State = TimelineWidgetState;

export type UseCalmLensFilmstripResult = State & Pick<FilmstripWidget, TimelineAction>;

const created = /* @__PURE__ */ (() =>
  createTimelinePieces<FilmstripOptions, State>({
    name: "filmstrip",
    component: "CalmLensFilmstrip",
    optionNames: FILMSTRIP_OPTION_NAMES,
    create: createFilmstrip,
    preview,
    sheets: filmstripSheets,
    provide: ({ messages }) => ({ messages }),
  }))();

export const filmstripPieces = /* @__PURE__ */ (() => created.pieces)();

/**
 * What the filmstrip around it shows, and what can be done with it, for elements of your own. Use it
 * inside `CalmLensFilmstrip.Root`.
 */
export const useCalmLensFilmstrip = (): UseCalmLensFilmstripResult =>
  created.useWidget("useCalmLensFilmstrip");
