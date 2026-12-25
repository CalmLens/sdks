import type { CustomElementAttributes } from "../ui/ElementUtils";
import { createWidgetElement } from "../ui/ElementWidget";
import {
  createReportDialog,
  REPORT_DIALOG_OPTION_NAMES,
  type ReportDialogOptions,
  type ReportDialogWidget,
} from "../ui/report/Widget";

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

if (typeof customElements !== "undefined" && !customElements.get("calmlens-report-dialog"))
  customElements.define("calmlens-report-dialog", CalmLensReportDialogElement);

declare global {
  interface HTMLElementTagNameMap {
    "calmlens-report-dialog": CalmLensReportDialogElement;
  }
  namespace JSX {
    interface IntrinsicElements {
      "calmlens-report-dialog": CustomElementAttributes<Partial<ReportDialogOptions>>;
    }
  }
}
