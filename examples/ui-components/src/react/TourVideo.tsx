import { CalmLensVideo } from "calmlens/react";

export function TourVideo({ src }: { src: string }) {
  return <CalmLensVideo src={src} controls="custom" thumbnails="/videos/tour-thumbnails.vtt" />;
}
