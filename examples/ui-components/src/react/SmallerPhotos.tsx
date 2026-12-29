import { CalmLensUploader } from "calmlens/react";

export function SmallerPhotos() {
  return (
    <CalmLensUploader
      uploaderId="upl_4Lk8Qw2Xm9Rt5Vb3Nc7P"
      tokenUrl="/api/upload-token"
      accept="image/*"
      resize={{ maxWidth: 2560, maxHeight: 2560 }}
    />
  );
}
