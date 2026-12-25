<script lang="ts">
  import "calmlens/styles.css";
  import { CalmLensAsset } from "calmlens/svelte";

  let { assetId, src }: { assetId: string; src: string } = $props();

  async function getText(): Promise<string> {
    const response = await fetch(`/api/spreadsheets/${assetId}/text`);
    if (!response.ok) throw new Error("Spreadsheet text unavailable");
    return response.text();
  }
</script>

<CalmLensAsset {src} spreadsheet={{ getText }} />
