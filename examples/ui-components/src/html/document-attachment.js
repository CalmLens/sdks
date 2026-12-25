import "calmlens/elements";

export function mountDocumentAttachment(container, { src, info }) {
  const viewer = document.createElement("calmlens-document-viewer");
  viewer.setAttribute("src", src);
  viewer.setAttribute("label", "Attachment");
  viewer.style.display = "block";
  viewer.style.height = "600px";
  viewer.asset = info;
  container.replaceChildren(viewer);
}
