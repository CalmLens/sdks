import "calmlens/elements";

// Save the crop with your own record: the uploaded image stays as it is.
export function mountPhotoCrop(container, { src, alt, onSave }) {
  const cropper = document.createElement("calmlens-cropper");
  cropper.src = `${src}/rendered`;
  cropper.label = alt;

  const save = document.createElement("button");
  save.type = "button";
  save.textContent = "Save";
  save.onclick = () => {
    const crop = cropper.getCrop();
    if (crop) onSave(crop);
  };
  container.replaceChildren(cropper, save);
}
