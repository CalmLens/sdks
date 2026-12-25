<script lang="ts">
  import "calmlens/styles.css";
  import { type CalmLensUpload, CalmLensUploader, setCalmLensContext } from "calmlens/svelte";

  let {
    onAvatarUploaded,
    onGalleryUploaded,
  }: {
    onAvatarUploaded: (upload: CalmLensUpload) => void;
    onGalleryUploaded: (upload: CalmLensUpload) => void;
  } = $props();

  setCalmLensContext({
    uploaderId: "upl_4Lk8Qw2Xm9Rt5Vb3Nc7P",
    tokenUrl: "/api/calmlens/upload-token",
  });
</script>

<CalmLensUploader onUploaded={onAvatarUploaded} />
<CalmLensUploader multiple onUploaded={onGalleryUploaded} />
