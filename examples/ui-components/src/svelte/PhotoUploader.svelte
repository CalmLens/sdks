<script lang="ts">
  import "calmlens/styles.css";
  import { type CalmLensUpload, CalmLensUploader } from "calmlens/svelte";

  let { onUploaded }: { onUploaded: (upload: CalmLensUpload) => void } = $props();
</script>

<CalmLensUploader
  uploaderId="upl_4Lk8Qw2Xm9Rt5Vb3Nc7P"
  tokenUrl="/api/upload-token"
  accept="image/*"
  maxFileSizeInBytes={10 * 1024 * 1024}
  {onUploaded}
/>
