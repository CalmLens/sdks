import "calmlens/elements";

// `pages` holds the numbers of the pages to keep, in order. Save it with your own record.
export function mountPageOrder(container, { src, pages, onChange }) {
  const strip = document.createElement("calmlens-page-strip");
  strip.src = `${src}/rendered`;
  strip.label = "Pages";
  strip.pages = pages;
  strip.onPagesChange = onChange;
  container.replaceChildren(strip);
}
