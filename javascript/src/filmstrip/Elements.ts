import { type AttachableWidget, createElementWidget } from "../ui/Attach";
import { createWidgetElement } from "../ui/ElementWidget";
import {
  createFilmstrip,
  FILMSTRIP_OPTION_NAMES,
  type FilmstripOptions,
  type FilmstripWidget,
  filmstripServerRoot,
  renderFilmstripPreview,
} from "../ui/filmstrip/Widget";
import { TIMELINE_ATTRIBUTES } from "../ui/timeline/Timeline";

/**
 * `<calmlens-filmstrip media="clip">`. A video's frames along its length, which are also its
 * controls: it plays, seeks and shows the time of the `<video>` whose `id` is in `media`. Set its
 * options as properties, or as attributes for text, numbers and switches.
 */
export const CalmLensFilmstripElement = /* @__PURE__ */ createWidgetElement<
  FilmstripOptions,
  FilmstripWidget,
  "play" | "pause"
>({
  optionNames: FILMSTRIP_OPTION_NAMES,
  attributes: { ...TIMELINE_ATTRIBUTES, src: "text" },
  create: createFilmstrip,
  methods: ["play", "pause"],
});
export type CalmLensFilmstripElement = InstanceType<typeof CalmLensFilmstripElement>;

/** A video's frames and controls, for `attach`. */
export const filmstripWidget: AttachableWidget<FilmstripOptions, CalmLensFilmstripElement> =
  /* @__PURE__ */ createElementWidget({
    name: "filmstrip",
    element: CalmLensFilmstripElement,
    optionNames: FILMSTRIP_OPTION_NAMES,
    preview: renderFilmstripPreview,
    root: filmstripServerRoot,
  });
