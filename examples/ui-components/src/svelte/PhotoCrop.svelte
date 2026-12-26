<script lang="ts">
  import { CalmLensCropper, type ImageCrop } from "calmlens/svelte";

  // Save the crop with your own record: the uploaded image stays as it is.
  let { src, alt, onSave }: { src: string; alt: string; onSave: (crop: ImageCrop) => void } =
    $props();
  let crop = $state.raw<ImageCrop>();
</script>

<CalmLensCropper
  src={`${src}/rendered`}
  label={alt}
  value={crop}
  onChange={(next: ImageCrop) => (crop = next)}
/>
<button type="button" disabled={!crop} onclick={() => crop && onSave(crop)}>Save</button>
