import "calmlens/elements";

export function mountSmallerPhotos(container) {
  const uploader = document.createElement("calmlens-uploader");
  uploader.setAttribute("uploader-id", "upl_4Lk8Qw2Xm9Rt5Vb3Nc7P");
  uploader.setAttribute("token-url", "/api/upload-token");
  uploader.setAttribute("accept", "image/*");
  uploader.resize = { maxWidth: 2560, maxHeight: 2560 };
  container.replaceChildren(uploader);
}
