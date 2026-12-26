import {
  createFilmstrip,
  FILMSTRIP_OPTION_NAMES,
  type FilmstripOptions,
  type FilmstripWidget,
  renderFilmstripPreview,
} from "../ui/filmstrip/Widget";
import { timelineRoot } from "../ui/timeline/Timeline";
import { createWidgetComponent } from "../ui/VueWidget";

/**
 * A video's frames along its length, which are also its controls: press play, click or drag along
 * them to seek, or use the arrow keys. It controls the `<video>` in `media`, or your own player
 * through `currentTime`, `duration`, `playing`, `onSeek` and `onPlayingChange`. With `range` and
 * `onRangeChange` it has handles to trim with.
 */
export const CalmLensFilmstrip = /* @__PURE__ */ createWidgetComponent<
  FilmstripOptions,
  FilmstripWidget,
  "play" | "pause"
>({
  name: "filmstrip",
  displayName: "CalmLensFilmstrip",
  optionNames: FILMSTRIP_OPTION_NAMES,
  booleans: ["playing", "trackOnly", "disabled"],
  create: createFilmstrip,
  methods: ["play", "pause"],
  provide: ({ messages }) => ({ messages }),
  preview: renderFilmstripPreview,
  attributes: timelineRoot,
});
