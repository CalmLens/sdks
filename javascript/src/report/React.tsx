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
import { reportDialogPieces } from "./Pieces";

export type CalmLensReportDialogHandle = Pick<ReportDialogWidget, "show" | "close">;
export type CalmLensReportDialogProps = WidgetProps<ReportDialogOptions>;

/** The report dialog with its own layout. */
const StyledReportDialog = /* @__PURE__ */ createWidgetComponent<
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

/**
 * A dialog where someone says what's wrong with a post, a message or a person.
 *
 * For a layout of your own, put its pieces inside `CalmLensReportDialog.Root`.
 */
export const CalmLensReportDialog = /* @__PURE__ */ Object.assign(
  StyledReportDialog,
  reportDialogPieces,
);

export {
  type ReportReasonProps,
  type UseCalmLensReportDialogResult,
  useCalmLensReportDialog,
} from "./Pieces";
