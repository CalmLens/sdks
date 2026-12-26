import { CalmLensCropper, type ImageCrop } from "calmlens/react";
import { useState } from "react";

// Save the crop with your own record: the uploaded image stays as it is.
export function PhotoCrop({
  src,
  alt,
  onSave,
}: {
  src: string;
  alt: string;
  onSave: (crop: ImageCrop) => void;
}) {
  const [crop, setCrop] = useState<ImageCrop>();
  return (
    <>
      <CalmLensCropper src={`${src}/rendered`} label={alt} value={crop} onChange={setCrop} />
      <button type="button" disabled={!crop} onClick={() => crop && onSave(crop)}>
        Save
      </button>
    </>
  );
}
