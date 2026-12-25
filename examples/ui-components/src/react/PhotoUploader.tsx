import { type CalmLensUpload, CalmLensUploader } from "calmlens/react";

export function PhotoUploader({ onUploaded }: { onUploaded: (upload: CalmLensUpload) => void }) {
  return (
    <CalmLensUploader
      uploaderId="upl_4Lk8Qw2Xm9Rt5Vb3Nc7P"
      tokenUrl="/api/upload-token"
      accept="image/*"
      maxFileSizeInBytes={10 * 1024 * 1024}
      onUploaded={onUploaded}
    />
  );
}
