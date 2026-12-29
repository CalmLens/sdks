import { CalmLensUploader } from "calmlens/react";

export function UploadDialog() {
  return (
    <CalmLensUploader
      uploaderId="upl_4Lk8Qw2Xm9Rt5Vb3Nc7P"
      tokenUrl="/api/upload-token"
      modal
      triggerLabel="Add photos"
    />
  );
}
