import { CalmLensUploader } from "calmlens/react";

async function checkAvatar({ assetId }: { assetId: string }) {
  const { ok } = await fetch(`/api/avatar-check/${assetId}`).then((response) => response.json());
  return ok ? undefined : "You've used this picture before. Choose a different one.";
}

export function CheckedUploader() {
  return (
    <CalmLensUploader uploaderId="avatars" tokenUrl="/api/upload-token" checkUpload={checkAvatar} />
  );
}
