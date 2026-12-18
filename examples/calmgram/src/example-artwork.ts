import type data from "./example-data.json";

type ExamplePostMedia = NonNullable<(typeof data.posts)[number]["media"]>;

/**
 * Both apps serve the same local files from assets/post-examples: photographs as WebP, and the
 * voice-note waveform, which has no photographic subject, as an illustration.
 */
export const examplePostArtworkUrl = (media: ExamplePostMedia) =>
  `/post-examples/${media}.${media === "voice" ? "svg" : "webp"}`;

export type ExamplePostAssetType = "Text" | "Image" | "Audio" | "Video" | "Document" | "Website";

/** The kind of asset each example post stands for; a photo stands for the post's media. */
const EXAMPLE_POST_ASSET_TYPES: Partial<Record<ExamplePostMedia, ExamplePostAssetType>> = {
  voice: "Audio",
  hastings: "Video",
  "camcorder-silver": "Video",
  tea: "Video",
  camcorder: "Video",
  poppies: "Video",
  seedlings: "Video",
  bikes: "Video",
  "history-books": "Document",
  "payment-card": "Document",
  "bayeux-tapestry": "Document",
  "roast-lamb": "Document",
  "tomato-soup": "Website",
  "police-tape": "Website",
  laptop: "Website",
  "fire-engine": "Website",
  telephone: "Website",
};
export const examplePostAssetType = (media?: ExamplePostMedia): ExamplePostAssetType =>
  media ? (EXAMPLE_POST_ASSET_TYPES[media] ?? "Image") : "Text";
