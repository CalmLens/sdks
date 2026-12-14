import "calmlens/elements";

// Your server answers POST /api/calmlens/picker-token with { token } for a signed-in editor.
export function openImagePicker(container, { projectId, onPicked, onClose }) {
  const picker = document.createElement("calmlens-media-picker");
  picker.setAttribute("project-id", projectId);
  picker.setAttribute("token-url", "/api/calmlens/picker-token");
  picker.setAttribute("accept", "image/*");
  picker.setAttribute("multiple", "");
  picker.setAttribute("cancelable", "");
  picker.addEventListener("calmlens-select", (event) => onPicked(event.detail));
  picker.addEventListener("calmlens-cancel", () => onClose());
  container.replaceChildren(picker);
}
