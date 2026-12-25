import "calmlens/elements";

export function mountProfilePhotos(container, photos) {
  const editor = document.createElement("calmlens-photo-editor");

  // Your server keeps the member's photos. Each call returns them as they are now.
  async function savePhotos(method, body) {
    const response = await fetch("/api/profile/photos", {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error("We couldn't save your photos. Try again.");
    editor.photos = await response.json();
  }

  editor.uploaderId = "upl_4Lk8Qw2Xm9Rt5Vb3Nc7P";
  editor.tokenUrl = "/api/upload-token";
  editor.photos = photos;
  editor.onAdd = ({ assetId }) => savePhotos("POST", { assetId });
  editor.onRemove = ({ id }) => savePhotos("DELETE", { id });
  editor.onReorder = (ids) => savePhotos("PUT", { ids });
  container.replaceChildren(editor);
}
