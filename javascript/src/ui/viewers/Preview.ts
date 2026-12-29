import { widgetButtonAttrs } from "../Button";
import type { Child } from "../Dom";
import { resolveLocaleMessages } from "../Locale";
import { serverDraw } from "../ServerHtml";
import { serverRoot } from "../ServerTheme";
import type { SpreadsheetViewerOptions } from "./ViewerAsset";
import {
  drawLoading,
  drawSheet,
  drawSheets,
  drawText,
  readSheets,
  rowsPerPage,
} from "./ViewerContent";
import { resolveViewerMessages } from "./ViewerMessages";
import { ViewerUrls } from "./ViewerUrls";

/** What a viewer shows with no requests: the text it was given, or that it's loading. */
const viewerText = ({ asset, text, getText }: SpreadsheetViewerOptions): string | undefined => {
  if (asset.availability && asset.availability !== "available") return undefined;
  const extracted = asset.content?.extractedText;
  return text ?? (!getText && extracted?.type === "string" ? extracted.content : undefined);
};

type ViewerKind = "text" | "document" | "spreadsheet";

/** The attributes a viewer sets on its own element, for the server's. */
export const viewerServerRoot = (kind: ViewerKind, options: SpreadsheetViewerOptions) => ({
  ...serverRoot("viewer", { classNames: options.classNames, locale: options.locale }),
  "data-cl-kind": kind,
  "data-cl-state": kind !== "document" && viewerText(options) !== undefined ? "loaded" : "loading",
});

/** The initial content of a standalone viewer or a text-based CalmLensAsset. */
export function renderViewerPreview(kind: ViewerKind, options: SpreadsheetViewerOptions): string {
  const { asset, label, pageSize } = options;
  const { el } = serverDraw;
  const messages = resolveViewerMessages(
    resolveLocaleMessages("viewer", options.locale, options.messages),
  );
  const frame = (...children: Child[]) =>
    String(el("div", { "data-cl-part": "viewer-frame" }, children));

  if (kind === "document") {
    const urls = new ViewerUrls(options);
    const href = urls.url("rendered");
    const available = !asset.availability || asset.availability === "available";
    // A PDF needs script to draw, so without it there's a link, and a still when there is one.
    const fallback =
      available &&
      /^https?:\/\//i.test(href) &&
      el("noscript", {}, [
        el("a", { ...widgetButtonAttrs("viewer-link"), href }, [messages.openDocument]),
        asset.content?.preview &&
          el("img", { src: urls.url("preview"), alt: label ?? asset.altText ?? "", width: "100%" }),
      ]);
    return frame(drawLoading(serverDraw, messages.loading, options.icons, fallback));
  }

  const text = viewerText(options);
  if (text === undefined) return frame(drawLoading(serverDraw, messages.loading, options.icons));
  if (kind === "text") return frame(drawText(serverDraw, { text, label }, messages));
  const sheets = readSheets(text);
  const [first] = sheets;
  let ids = 0;
  const { root } = drawSheets(
    serverDraw,
    sheets,
    (name) => `calmlens-${asset.id}-${name}-${++ids}`,
    label,
    messages,
    first && drawSheet(serverDraw, first, 0, rowsPerPage(pageSize), messages),
  );
  return frame(root);
}
