// Custom elements have no provider wrapper, so share options with a small helper.
import "calmlens/elements";

const SHARED_OPTIONS = {
  "uploader-id": "upl_4Lk8Qw2Xm9Rt5Vb3Nc7P",
  "token-url": "/api/calmlens/upload-token",
};

function createUploader({ multiple = false, onUploaded }) {
  const uploader = document.createElement("calmlens-uploader");
  for (const [name, value] of Object.entries(SHARED_OPTIONS)) {
    uploader.setAttribute(name, value);
  }
  if (multiple) uploader.setAttribute("multiple", "");
  uploader.addEventListener("calmlens-uploaded", (event) => onUploaded(event.detail));
  return uploader;
}

export function mountProfileUploads(container, { onAvatarUploaded, onGalleryUploaded }) {
  container.replaceChildren(
    createUploader({ onUploaded: onAvatarUploaded }),
    createUploader({ multiple: true, onUploaded: onGalleryUploaded }),
  );
}
