import { CalmLensPhotoEditor, type EditorPhoto } from "calmlens/react";

// Your server keeps the member's photos. Each call returns them as they are now.
async function savePhotos(method: string, body: object): Promise<EditorPhoto[]> {
  const response = await fetch("/api/profile/photos", {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error("We couldn't save your photos. Try again.");
  return response.json();
}

export function ProfilePhotos({
  photos,
  onChange,
}: {
  photos: EditorPhoto[];
  onChange: (photos: EditorPhoto[]) => void;
}) {
  return (
    <CalmLensPhotoEditor
      photos={photos}
      uploaderId="upl_4Lk8Qw2Xm9Rt5Vb3Nc7P"
      tokenUrl="/api/upload-token"
      onAdd={async ({ assetId }) => onChange(await savePhotos("POST", { assetId }))}
      onRemove={async ({ id }) => onChange(await savePhotos("DELETE", { id }))}
      onReorder={async (ids) => onChange(await savePhotos("PUT", { ids }))}
    />
  );
}
