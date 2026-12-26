import {
  createReportDialog,
  REPORT_DIALOG_OPTION_NAMES,
  type ReportDialogOptions,
  type ReportDialogWidget,
  renderReportDialogPreview,
} from "../ui/report/Widget";
import { createWidgetComponent } from "../ui/VueWidget";

/**
 * A dialog where someone says what's wrong with a post, a message or a person.
 */
export const CalmLensReportDialog = /* @__PURE__ */ createWidgetComponent<
  ReportDialogOptions,
  ReportDialogWidget,
  "show" | "close"
>({
  name: "report",
  displayName: "CalmLensReportDialog",
  optionNames: REPORT_DIALOG_OPTION_NAMES,
  booleans: ["open"],
  create: createReportDialog,
  methods: ["show", "close"],
  preview: renderReportDialogPreview,
});
