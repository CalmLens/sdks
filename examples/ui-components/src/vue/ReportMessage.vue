<script setup lang="ts">
import "calmlens/styles.css";
import { CalmLensReportDialog, type ReportSubmission } from "calmlens/vue";
import { ref } from "vue";

defineProps<{ assetId: string }>();
const open = ref(false);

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

<template>
  <button type="button" @click="open = true">Report</button>
  <CalmLensReportDialog
    :open="open"
    :subject="assetId"
    :on-report="sendReport"
    @close="open = false"
  />
</template>
