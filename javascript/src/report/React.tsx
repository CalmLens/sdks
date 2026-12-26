"use client";

import { reportSheets } from "../ui/ReactStyleSheets";
import { createWidgetComponent, type WidgetProps } from "../ui/ReactWidget";
import {
  createReportDialog,
  REPORT_DIALOG_OPTION_NAMES,
  type ReportDialogOptions,
  type ReportDialogWidget,
  renderReportDialogPreview,
} from "../ui/report/Widget";

export type CalmLensReportDialogHandle = Pick<ReportDialogWidget, "show" | "close">;
export type CalmLensReportDialogProps = WidgetProps<ReportDialogOptions>;

/**
 * A dialog where someone says what's wrong with a post, a message or a person.
 */
export const CalmLensReportDialog = /* @__PURE__ */ createWidgetComponent<
  ReportDialogOptions,
  ReportDialogWidget,
  keyof CalmLensReportDialogHandle
>({
  name: "report",
  displayName: "CalmLensReportDialog",
  optionNames: REPORT_DIALOG_OPTION_NAMES,
  create: createReportDialog,
  methods: ["show", "close"],
  sheets: reportSheets,
  preview: renderReportDialogPreview,
});
