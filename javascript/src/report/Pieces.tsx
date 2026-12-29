"use client";

// The report dialog's pieces, for a layout of your own: `CalmLensReportDialog.Root` and what goes in it.
import { createWidgetPieces } from "../ui/ReactPieces";
import { reportSheets } from "../ui/ReactStyleSheets";
import {
  createReportDialog,
  reportDialogPieces as preview,
  REPORT_DIALOG_OPTION_NAMES,
  type ReportDialogOptions,
  type ReportDialogState,
  type ReportDialogWidget,
  type ReportReason,
} from "../ui/report/Widget";

export interface ReportReasonProps {
  /** The reason it's for. Inside `Reasons` that draws each one itself, it's that one. */
  reason?: ReportReason;
}

type ReportDialogAction = "show" | "close" | "setReason" | "setNote" | "submit";

export type UseCalmLensReportDialogResult = ReportDialogState &
  Pick<ReportDialogWidget, ReportDialogAction>;

const created = /* @__PURE__ */ (() => {
  const { Root, piece, list, useWidget } = createWidgetPieces<
    ReportDialogOptions,
    ReportDialogState,
    ReportDialogWidget,
    ReportDialogAction
  >({
    name: "report",
    component: "CalmLensReportDialog",
    optionNames: REPORT_DIALOG_OPTION_NAMES,
    create: createReportDialog,
    preview,
    sheets: reportSheets,
    actions: ["show", "close", "setReason", "setNote", "submit"],
  });
  const ofReason = {
    own: ["reason"] as const,
    keyOf: ({ reason }: ReportReasonProps) => {
      if (!reason)
        throw new Error(
          "[calmlens] CalmLensReportDialog.Reason needs a reason, or Reasons around it",
        );
      return reason;
    },
  };
  return {
    useWidget,
    pieces: {
      /**
       * Runs the dialog. It takes every option `CalmLensReportDialog` does, and your layout, which
       * can also hold the button that opens it.
       */
      Root,
      /** The modal `<dialog>`. Leave it out to show the form in the page. */
      Dialog: piece("dialog", "Dialog", "dialog"),
      /** The form, until the report is sent. */
      Form: piece("form", "Form", "form"),
      /** The dialog's name. */
      Title: piece("title", "Title", "h2"),
      /** The reasons to choose from. Its child can be a function that draws each with `Reason`. */
      Reasons: list<"fieldset", ReportReason>("reasons", "Reasons", "fieldset", {
        item: "reason",
        items: ({ reasons }) => reasons,
        idOf: ({ id }) => id,
      }),
      Reason: piece<"label", ReportReasonProps>("reason", "Reason", "label", ofReason),
      ReasonInput: piece<"input", ReportReasonProps>(
        "reason-input",
        "ReasonInput",
        "input",
        ofReason,
      ),
      /** The box for more detail. */
      Note: piece("note", "Note", "textarea"),
      /** What's missing, or why the report wasn't sent. */
      Error: piece("error", "Error", "p"),
      Cancel: piece("cancel", "Cancel", "button"),
      /** Sends the report. Put it inside `Form`. */
      Submit: piece("submit", "Submit", "button"),
      /** Thanks the reader, once the report is sent. */
      Thanks: piece("thanks", "Thanks", "div"),
      Close: piece("close", "Close", "button"),
    },
  };
})();

export const reportDialogPieces = /* @__PURE__ */ (() => created.pieces)();

/**
 * What the report dialog around it shows, and what can be done with it, for elements of your own.
 * Use it inside `CalmLensReportDialog.Root`.
 */
export const useCalmLensReportDialog = (): UseCalmLensReportDialogResult =>
  created.useWidget("useCalmLensReportDialog");
