// The web components, as plain HTML would use them (and Angular, Solid or Lit, which use
// custom elements the same way).
import "calmlens/elements";
import {
  ACCEPT,
  fetchAssetUrl,
  GALLERY_SIZES,
  GALLERY_WIDTHS,
  MAX_FILE_SIZE,
  playground,
} from "./playground";

export const mount = (target: HTMLElement) => {
  const { config } = playground.get();
  target.innerHTML = `
    <section class="panel">
      <h2>Upload</h2>
      <calmlens-uploader token-url="/api/upload-token" accept="${ACCEPT}" max-file-size-in-bytes="${MAX_FILE_SIZE}"></calmlens-uploader>
    </section>
    <section class="panel">
      <h2>Composer</h2>
      <calmlens-composer token-url="/api/upload-token" accept="${ACCEPT}" max-file-size-in-bytes="${MAX_FILE_SIZE}"></calmlens-composer>
      <p class="composer-status caption" hidden></p>
    </section>
    <section class="panel">
      <h2>Gallery</h2>
      <p class="empty">Uploads that aren't blocked appear here.</p>
      <ul class="gallery"></ul>
    </section>`;
  const uploader = target.querySelector("calmlens-uploader");
  const composer = target.querySelector("calmlens-composer");
  const composerStatus = target.querySelector<HTMLElement>(".composer-status");
  const gallery = target.querySelector(".gallery");
  const empty = target.querySelector<HTMLElement>(".empty");
  if (!uploader || !composer || !composerStatus || !gallery || !empty)
    throw new Error("The playground markup is missing");
  uploader.setAttribute("uploader-id", config.uploaderId);
  composer.setAttribute("uploader-id", config.uploaderId);
  if (config.baseUrl) {
    uploader.setAttribute("base-url", config.baseUrl);
    composer.setAttribute("base-url", config.baseUrl);
  }
  uploader.addEventListener("calmlens-uploaded", (event) =>
    playground.addUpload(event.detail, "Web components"),
  );
  composer.addEventListener("calmlens-submitted", (event) => {
    composerStatus.textContent = `Submitted: ${event.detail.text}`;
    composerStatus.hidden = false;
  });

  const unsubscribe = playground.subscribe(({ items, ageConfirmed, multiple }) => {
    uploader.toggleAttribute("multiple", multiple);
    composer.toggleAttribute("multiple", multiple);
    empty.hidden = items.length > 0;
    gallery.replaceChildren(
      ...items.map((item) => {
        const media = document.createElement("calmlens-asset");
        const attributes: Record<string, string | undefined> = {
          src: item.src,
          alt: item.name,
          "aspect-ratio": item.aspectRatio?.toString(),
          widths: GALLERY_WIDTHS.join(","),
          sizes: GALLERY_SIZES,
        };
        for (const [name, value] of Object.entries(attributes)) {
          if (value !== undefined) media.setAttribute(name, value);
        }
        media.setAttribute("viewer-claims", JSON.stringify({ ageConfirmed }));
        media.onExpired = () => fetchAssetUrl(item.assetId);
        media.addEventListener("calmlens-age-confirm-request", playground.reveal);
        const caption = document.createElement("p");
        caption.className = "caption";
        const chip = Object.assign(document.createElement("span"), {
          className: "chip",
          textContent: item.status ?? "submitted",
        });
        if (item.status) chip.dataset.status = item.status;
        caption.append(`${item.name} `, chip);
        const row = document.createElement("li");
        row.append(media, caption);
        return row;
      }),
    );
  });
  return () => {
    unsubscribe();
    target.replaceChildren();
  };
};
