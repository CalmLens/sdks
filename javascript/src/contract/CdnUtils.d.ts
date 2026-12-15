/**
 * Where each resource is served beneath an asset's URL. The HLS stream's master playlist is
 * `hls/index.m3u8` and the MPEG-DASH manifest is `dash/manifest.mpd`; media segments are the
 * other files beneath `hls/` and `dash/`.
 */
declare const ASSET_RESOURCE_PATHS: {
  readonly original: "original";
  readonly rendered: "rendered";
  readonly preview: "preview";
  readonly placeholder: "placeholder";
  readonly hls: "hls/index.m3u8";
  readonly dash: "dash/manifest.mpd";
  readonly captions: "captions.vtt";
  readonly embed: "embed";
  readonly info: "info";
};
export type { ASSET_RESOURCE_PATHS };