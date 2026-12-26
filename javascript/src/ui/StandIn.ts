// What shows in place of an image uploaded from this page until CalmLens serves it.

import { type LocalTransform, transformLocally } from "./LocalTransform";
import { notifyUploaded, type StandIn, type UploadedImage } from "./PlaceholderHash";

/** So an `<img>` that is then given this URL shows it in its first frame. */
const decodeAhead = (url: string) => {
  const image = new Image();
  image.src = url;
  return { image, ready: image.decode().catch(() => {}) };
};

/**
 * The uploaded file with a transform applied. The file as it is comes at once; one that has
 * to be drawn first is `undefined` until `onUploadedImage` says there is something new.
 */
export const standInFor = (
  uploaded: UploadedImage,
  transform: LocalTransform,
): StandIn | undefined => {
  const { file } = uploaded;
  if (!file) return undefined;
  uploaded.standIns ??= new Map();
  const { standIns } = uploaded;
  const isUnchanged = Object.keys(transform).length === 0;
  const key = JSON.stringify(transform);
  if (standIns.has(key)) return standIns.get(key);
  if (isUnchanged) {
    const url = URL.createObjectURL(file);
    const standIn = { url, width: uploaded.width, decoded: decodeAhead(url).image };
    standIns.set(key, standIn);
    return standIn;
  }
  standIns.set(key, undefined);
  void transformLocally(file, transform).then(async (made) => {
    if (!made || uploaded.standIns !== standIns) return;
    const url = URL.createObjectURL(made.blob);
    const { image, ready } = decodeAhead(url);
    await ready;
    if (uploaded.standIns !== standIns) return URL.revokeObjectURL(url);
    standIns.set(key, { url, width: made.width, decoded: image });
    notifyUploaded();
  });
  return undefined;
};
