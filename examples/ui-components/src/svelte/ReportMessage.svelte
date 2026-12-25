<script lang="ts">
  import "calmlens/styles.css";
  import { CalmLensReportDialog, type ReportSubmission } from "calmlens/svelte";

  let { assetId }: { assetId: string } = $props();
  let open = $state(false);

  // Your server answers POST /api/reports by asking CalmLens for a review of the asset.
  async function sendReport({ reason, note, subject }: ReportSubmission) {
    const response = await fetch("/api/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ assetId: subject, reason, note }),
    });
    if (!response.ok) throw new Error("Your report couldn't be sent. Try again.");
  }
</script>

<button type="button" onclick={() => (open = true)}>Report</button>
<CalmLensReportDialog
  {open}
  subject={assetId}
  onReport={sendReport}
  onClose={() => (open = false)}
/>
