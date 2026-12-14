<script lang="ts">
  import { CalmLensMediaPicker, type PickedAsset } from "calmlens/svelte";

  // Your server answers POST /api/calmlens/picker-token with { token } for a signed-in editor.
  let {
    projectId,
    onPicked,
    onClose,
  }: { projectId: string; onPicked: (assets: PickedAsset[]) => void; onClose: () => void } = $props();
</script>

<CalmLensMediaPicker
  projectId={projectId}
  tokenUrl="/api/calmlens/picker-token"
  accept="image/*"
  multiple
  onSelect={onPicked}
  onCancel={onClose}
/>
