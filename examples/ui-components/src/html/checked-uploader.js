import "calmlens/elements";

async function checkAvatar({ assetId }) {
  const { ok } = await fetch(`/api/avatar-check/${assetId}`).then((response) => response.json());
  return ok ? undefined : "You've used this picture before. Choose a different one.";
}

export function mountCheckedUploader(container) {
  const uploader = document.createElement("calmlens-uploader");
  uploader.setAttribute("uploader-id", "avatars");
  uploader.setAttribute("token-url", "/api/upload-token");
  uploader.checkUpload = checkAvatar;
  container.replaceChildren(uploader);
}
