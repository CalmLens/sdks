import { CalmLensVideo } from "calmlens/react";

// Plays the video's adaptive stream where it has one, and its file otherwise, with its preview
// still as the poster. Every other prop goes to the <video>.
export function PostVideo({ src, title }: { src: string; title: string }) {
  return <CalmLensVideo src={src} aria-label={title} width={1280} height={720} />;
}
