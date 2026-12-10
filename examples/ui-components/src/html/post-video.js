import "calmlens/elements";

// Plays the video's adaptive stream where it has one, and its file otherwise, with its preview
// still as the poster.
export function renderPostVideo(container, { src, title }) {
  const video = document.createElement("calmlens-video");
  video.setAttribute("src", src);
  video.setAttribute("label", title);
  video.setAttribute("width", "1280");
  video.setAttribute("height", "720");
  container.replaceChildren(video);
}
