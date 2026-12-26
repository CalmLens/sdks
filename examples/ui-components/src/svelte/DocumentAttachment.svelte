<script lang="ts">
  import "calmlens/styles.css";
  import type { AssetInfo } from "calmlens/app";
  import { CalmLensDocument } from "calmlens/svelte";

  let { src, info }: { src: string; info: AssetInfo } = $props();
</script>

<div style="height: 600px">
  <CalmLensDocument {src} asset={info} label="Attachment" />
</div>
