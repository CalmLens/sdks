import "calmlens/elements";

// Plays the audio's adaptive stream where it has one, and its file otherwise, below its waveform.
export function renderEpisodeAudio(container, { src, title }) {
  const audio = document.createElement("calmlens-audio");
  audio.setAttribute("src", src);
  audio.setAttribute("label", title);
  container.replaceChildren(audio);
}
