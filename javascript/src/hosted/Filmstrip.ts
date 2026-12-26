import {
  createFilmstrip,
  FILMSTRIP_OPTION_NAMES,
  type FilmstripOptions,
  type FilmstripWidget,
} from "../ui/filmstrip";
import { renderFilmstripPreview } from "../ui/ServerPreview";
import { type HostedWidget, hostWidget, takeDefaults } from "./Hosted";

export type { FilmstripOptions };
export type FilmstripHandle = Pick<FilmstripWidget, "play" | "pause">;

export const hostedFilmstrip: HostedWidget<FilmstripOptions, FilmstripHandle> =
  /* @__PURE__ */ hostWidget({
    name: "filmstrip",
    optionNames: FILMSTRIP_OPTION_NAMES,
    methods: ["play", "pause"],
    withDefaults: /* @__PURE__ */ takeDefaults("messages", "theme"),
    preview: renderFilmstripPreview,
    create: createFilmstrip,
  });
