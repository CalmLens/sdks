<script lang="ts">
  import "calmlens/styles.css";
  import type { AssetInfo } from "calmlens/app";
  import { CalmLensDocumentViewer } from "calmlens/svelte";

  let { src, info }: { src: string; info: AssetInfo } = $props();
</script>

<div style="height: 600px">
  <CalmLensDocumentViewer {src} asset={info} label="Attachment" />
</div>
