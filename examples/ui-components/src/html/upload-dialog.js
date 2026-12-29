import "calmlens/elements";

export function mountUploadDialog(container) {
  const uploader = document.createElement("calmlens-uploader");
  uploader.setAttribute("uploader-id", "upl_4Lk8Qw2Xm9Rt5Vb3Nc7P");
  uploader.setAttribute("token-url", "/api/upload-token");
  uploader.setAttribute("modal", "");
  uploader.setAttribute("trigger-label", "Add photos");
  container.replaceChildren(uploader);
}
