import type { Asset } from "../../client/CalmLensTypes";

export type ReviewQueueDecision = "allowed" | "limited" | "age-restricted" | "blocked";

export interface ReviewQueueItem {
  /** Your ID for the item, such as its asset ID. */
  id: string;
  type: "text" | "image" | "video" | "audio" | "file";
  text?: string;
  /** Where a reviewer's browser gets the file: a signed asset URL from your server. */
  url?: string;
  name?: string;
  alt?: string;
  author?: string;
  queuedAt?: Date | string | number;
  /** Why it's in the queue: `sampled`, `uncertain`, `reported`, `held` or your own text. */
  reason?: string;
  /** What whoever reported it said. */
  reportNote?: string;
  /** What moderation found, in words a reviewer reads. */
  categories?: readonly string[];
  /** The decision as it stands. Changing it needs a note. */
  decision?: ReviewQueueDecision | "purged";
  /** Earlier posts the item answers, oldest first. */
  context?: readonly { author?: string; text: string }[];
}

const TYPES: Partial<Record<string, ReviewQueueItem["type"]>> = {
  "plaintext-document": "text",
  image: "image",
  video: "video",
  audio: "audio",
};

/**
 * What the review queue widget shows for an asset, for your server to send to it. Add the asset's
 * `text`, or a signed `url`, and anything only your app knows, such as the author's name.
 */
export const reviewQueueItem = (
  asset: Pick<Asset, "id" | "type" | "name" | "altText" | "authorId" | "classification">,
  extra: Partial<Omit<ReviewQueueItem, "id">> = {},
): ReviewQueueItem => {
  const { moderation } = asset.classification;
  const { pendingReview } = moderation ?? {};
  return {
    id: asset.id,
    type: TYPES[asset.type] ?? "file",
    name: asset.name,
    alt: asset.altText ?? undefined,
    author: asset.authorId ?? undefined,
    queuedAt: pendingReview?.requestedAt,
    reason: pendingReview?.reason,
    decision: (moderation?.decision as ReviewQueueItem["decision"]) ?? undefined,
    ...extra,
  };
};
