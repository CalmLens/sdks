<script lang="ts">
  import "calmlens/uploader.css";
  import { CalmLensUploader } from "calmlens/svelte";
</script>

<CalmLensUploader
  uploaderId="upl_4Lk8Qw2Xm9Rt5Vb3Nc7P"
  tokenUrl="/api/upload-token"
  accept="image/*"
  resize={{ maxWidth: 2560, maxHeight: 2560 }}
/>
