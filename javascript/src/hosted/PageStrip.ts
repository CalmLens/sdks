import {
  createPageStrip,
  PAGE_STRIP_OPTION_NAMES,
  type PageStripOptions,
  type PageStripWidget,
  renderPageStripPreview,
} from "../ui/pages";
import { type HostedWidget, hostWidget, takeDefaults } from "./Hosted";

export type { PageStripOptions };

export const hostedPageStrip: HostedWidget<PageStripOptions, object> = /* @__PURE__ */ hostWidget<
  PageStripOptions,
  PageStripWidget,
  object
>({
  name: "pages",
  optionNames: PAGE_STRIP_OPTION_NAMES,
  withDefaults: /* @__PURE__ */ takeDefaults("theme"),
  preview: renderPageStripPreview,
  create: createPageStrip,
});
