import "calmlens/elements";

// Plays the part between the handles, and calls `onChange` as they move.
export function mountClipTrimmer(container, { src, title, range, onChange }) {
  const player = document.createElement("audio");
  player.src = `${src}/rendered`;
  player.preload = "metadata";

  const waveform = document.createElement("calmlens-waveform");
  waveform.media = player;
  waveform.src = src;
  waveform.label = title;
  waveform.range = range;
  waveform.onRangeChange = (next) => {
    waveform.range = next;
    onChange(next);
  };
  container.replaceChildren(player, waveform);
}
