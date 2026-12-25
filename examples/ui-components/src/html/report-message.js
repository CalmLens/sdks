import "calmlens/elements";

// One dialog serves the whole page: `show` takes what's being reported.
const dialog = document.createElement("calmlens-report-dialog");

// Your server answers POST /api/reports by asking CalmLens for a review of the asset.
dialog.onReport = async ({ reason, note, subject }) => {
  const response = await fetch("/api/reports", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ assetId: subject, reason, note }),
  });
  if (!response.ok) throw new Error("Your report couldn't be sent. Try again.");
};
document.body.append(dialog);

export function addReportButton(container, assetId) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Report";
  button.addEventListener("click", () => dialog.show(assetId));
  container.append(button);
}
