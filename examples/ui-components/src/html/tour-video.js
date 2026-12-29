import "calmlens/elements";

export function mountTourVideo(container, { src }) {
  const video = document.createElement("calmlens-video");
  video.setAttribute("src", src);
  video.setAttribute("controls", "custom");
  video.setAttribute("thumbnails", "/videos/tour-thumbnails.vtt");
  container.replaceChildren(video);
}
