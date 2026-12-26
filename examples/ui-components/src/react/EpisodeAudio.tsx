import { CalmLensAudio } from "calmlens/react";

// Plays the audio's adaptive stream where it has one, and its file otherwise, below its waveform.
// Every other prop goes to the <audio>.
export function EpisodeAudio({ src, title }: { src: string; title: string }) {
  return <CalmLensAudio src={src} aria-label={title} />;
}
