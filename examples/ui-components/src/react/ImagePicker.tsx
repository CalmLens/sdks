import { CalmLensMediaPicker, type PickedAsset } from "calmlens/react";

// Your server answers POST /api/calmlens/picker-token with { token } for a signed-in editor.
export function ImagePicker({
  siteId,
  onPicked,
  onClose,
}: {
  siteId: string;
  onPicked: (assets: PickedAsset[]) => void;
  onClose: () => void;
}) {
  return (
    <CalmLensMediaPicker
      site={siteId}
      tokenUrl="/api/calmlens/picker-token"
      accept="image/*"
      multiple
      onSelect={onPicked}
      onCancel={onClose}
    />
  );
}
