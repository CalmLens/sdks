import {
  createReportDialog,
  REPORT_DIALOG_OPTION_NAMES,
  type ReportDialogOptions,
  type ReportDialogWidget,
  renderReportDialogPreview,
} from "../ui/report";
import { type HostedWidget, hostWidget } from "./Hosted";

export type { ReportDialogOptions };
export type ReportDialogHandle = Pick<ReportDialogWidget, "show" | "close">;

export const hostedReportDialog: HostedWidget<ReportDialogOptions, ReportDialogHandle> =
  /* @__PURE__ */ hostWidget({
    name: "report",
    optionNames: REPORT_DIALOG_OPTION_NAMES,
    methods: ["show", "close"],
    preview: renderReportDialogPreview,
    create: createReportDialog,
  });
