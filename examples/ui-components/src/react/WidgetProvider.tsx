import { CalmLensProvider, type CalmLensUpload, CalmLensUploader } from "calmlens/react";

export function ProfileUploads({
  onAvatarUploaded,
  onGalleryUploaded,
}: {
  onAvatarUploaded: (upload: CalmLensUpload) => void;
  onGalleryUploaded: (upload: CalmLensUpload) => void;
}) {
  return (
    <CalmLensProvider uploaderId="upl_4Lk8Qw2Xm9Rt5Vb3Nc7P" tokenUrl="/api/calmlens/upload-token">
      <CalmLensUploader onUploaded={onAvatarUploaded} />
      <CalmLensUploader multiple onUploaded={onGalleryUploaded} />
    </CalmLensProvider>
  );
}
