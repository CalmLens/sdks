import {
  CalmLensReportDialog,
  type CalmLensReportDialogHandle,
  type ReportSubmission,
} from "calmlens/react";
import { useRef } from "react";

// Your server answers POST /api/reports by asking CalmLens for a review of the asset.
async function sendReport({ reason, note, subject }: ReportSubmission) {
  const response = await fetch("/api/reports", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ assetId: subject, reason, note }),
  });
  if (!response.ok) throw new Error("Your report couldn't be sent. Try again.");
}

export function ReportMessage({ assetId }: { assetId: string }) {
  const dialog = useRef<CalmLensReportDialogHandle>(null);

  return (
    <>
      <button type="button" onClick={() => dialog.current?.show(assetId)}>
        Report
      </button>
      <CalmLensReportDialog ref={dialog} onReport={sendReport} />
    </>
  );
}
