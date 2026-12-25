<script lang="ts">
  import "calmlens/styles.css";
  import { CalmLensPhotoEditor, type EditorPhoto } from "calmlens/svelte";

  let { photos = $bindable() }: { photos: EditorPhoto[] } = $props();

  // Your server keeps the member's photos. Each call returns them as they are now.
  async function savePhotos(method: string, body: object) {
    const response = await fetch("/api/profile/photos", {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error("We couldn't save your photos. Try again.");
    photos = await response.json();
  }
</script>

<CalmLensPhotoEditor
  {photos}
  uploaderId="upl_4Lk8Qw2Xm9Rt5Vb3Nc7P"
  tokenUrl="/api/upload-token"
  onAdd={({ assetId }) => savePhotos("POST", { assetId })}
  onRemove={({ id }) => savePhotos("DELETE", { id })}
  onReorder={(ids) => savePhotos("PUT", { ids })}
/>
