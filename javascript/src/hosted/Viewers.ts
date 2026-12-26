import {
  createDocumentViewer,
  createSpreadsheetViewer,
  createTextViewer,
  type DocumentViewerOptions,
  type SpreadsheetViewerOptions,
  type TextViewerOptions,
} from "../ui/viewers";
import { renderViewerPreview, viewerServerRoot } from "../ui/viewers/Preview";
import { VIEWER_OPTION_NAMES } from "../viewers/Options";
import { type HostedWidget, hostWidget, takeDefaults } from "./Hosted";

export type { DocumentViewerOptions, SpreadsheetViewerOptions, TextViewerOptions };

const hostViewer = <O extends TextViewerOptions>(
  kind: "text" | "document" | "spreadsheet",
  create: Parameters<typeof hostWidget<O, ReturnType<typeof createTextViewer>>>[0]["create"],
): HostedWidget<O, object> =>
  hostWidget<O, ReturnType<typeof createTextViewer>, object>({
    name: kind,
    optionNames: VIEWER_OPTION_NAMES,
    withDefaults: takeDefaults("viewerClaims", "messages"),
    attributes: (options) => viewerServerRoot(kind, options),
    preview: (options) => renderViewerPreview(kind, options),
    create,
  });

export const hostedText: HostedWidget<TextViewerOptions, object> = /* @__PURE__ */ hostViewer(
  "text",
  createTextViewer,
);
export const hostedDocument: HostedWidget<DocumentViewerOptions, object> =
  /* @__PURE__ */ hostViewer("document", createDocumentViewer);
export const hostedSpreadsheet: HostedWidget<SpreadsheetViewerOptions, object> =
  /* @__PURE__ */ hostViewer("spreadsheet", createSpreadsheetViewer);
