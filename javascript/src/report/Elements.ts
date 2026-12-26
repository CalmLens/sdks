import { type AttachableWidget, createElementWidget } from "../ui/Attach";
import { createWidgetElement } from "../ui/ElementWidget";
import {
  createReportDialog,
  REPORT_DIALOG_OPTION_NAMES,
  type ReportDialogOptions,
  type ReportDialogWidget,
  renderReportDialogPreview,
} from "../ui/report/Widget";
import { serverRoot } from "../ui/ServerTheme";

/**
 * `<calmlens-report-dialog>`. A dialog where someone says what's wrong with a post, a message or
 * a person. Set its options as properties, or as attributes for text, numbers and switches.
 */
export const CalmLensReportDialogElement = /* @__PURE__ */ createWidgetElement<
  ReportDialogOptions,
  ReportDialogWidget,
  "show" | "close"
>({
  optionNames: REPORT_DIALOG_OPTION_NAMES,
  attributes: { open: "boolean", noteMaxLength: "number" },
  required: [],
  create: createReportDialog,
  methods: ["show", "close"],
});
export type CalmLensReportDialogElement = InstanceType<typeof CalmLensReportDialogElement>;

/** The report dialog, for `attach`. */
export const reportDialogWidget: AttachableWidget<
  ReportDialogOptions,
  CalmLensReportDialogElement
> = /* @__PURE__ */ createElementWidget({
  name: "report-dialog",
  element: CalmLensReportDialogElement,
  optionNames: REPORT_DIALOG_OPTION_NAMES,
  preview: renderReportDialogPreview,
  root: (options) => serverRoot("report", options),
});
