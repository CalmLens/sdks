import "calmlens/elements";

// The asset URL is public, or signed by your server for a private asset. The browser picks the
// smallest width that fills the image's laid-out size; the blurred placeholder shows until it loads.
export function renderProductImage(container, { src, name }) {
  const image = document.createElement("calmlens-image");
  image.setAttribute("src", src);
  image.setAttribute("alt", name);
  image.setAttribute("width", "1600");
  image.setAttribute("height", "1200");
  image.setAttribute("sizes", "(min-width: 768px) 50vw, 100vw");
  image.setAttribute("transform", "format=auto");
  container.replaceChildren(image);
}
