<script lang="ts">
  import "calmlens/styles.css";
  import { CalmLensUploader } from "calmlens/svelte";

  async function checkAvatar({ assetId }: { assetId: string }) {
    const { ok } = await fetch(`/api/avatar-check/${assetId}`).then((response) => response.json());
    return ok ? undefined : "You've used this picture before. Choose a different one.";
  }
</script>

<CalmLensUploader uploaderId="avatars" tokenUrl="/api/upload-token" checkUpload={checkAvatar} />
