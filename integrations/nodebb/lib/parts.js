// What CalmLens checked of a post: each part (its text, each image) keyed by a hash of its
// content, with the asset that checked it and that asset's decision.

import { createHash } from "node:crypto";

const SHOWN = new Set(["allowed", "limited"]);
const HELD = new Set(["age-restricted", "blocked", "purged"]);

/** How a decision treats a part: `show`, `hold` or `pending` (no decision yet). */
export const outcomeOf = (decision) =>
  SHOWN.has(decision) ? "show" : HELD.has(decision) ? "hold" : "pending";

const digest = (content) => createHash("sha256").update(content).digest("hex").slice(0, 16);

export const textKey = (text) => `text:${digest(text)}`;
export const uploadKey = (bytes) => `upload:${digest(bytes)}`;

/** The asset IDs of the parts a post is held for: held decisions, and undecided ones when `holdPending`. */
export const heldAssetIds = (parts, holdPending = false) =>
  Object.values(parts)
    .filter(({ decision }) => {
      const outcome = outcomeOf(decision);
      return outcome === "hold" || (outcome === "pending" && holdPending);
    })
    .map(({ assetId }) => assetId);

/** The parts with the given assets' decisions replaced. */
export const deciding = (parts, assetIds, decision) =>
  Object.fromEntries(
    Object.entries(parts).map(([key, part]) => [
      key,
      assetIds.includes(part.assetId) ? { ...part, decision } : part,
    ]),
  );

export const keyOf = (parts, assetId) =>
  Object.entries(parts).find(([, part]) => part.assetId === assetId)?.[0];

export const textAssetIds = (parts) =>
  Object.entries(parts)
    .filter(([key]) => key.startsWith("text:"))
    .map(([, part]) => part.assetId);

/** The external ID of a post's part: `nodebb-post-<pid>-<text|upload>-<hash>`. */
export const externalIdOf = (pid, key) => `nodebb-post-${pid}-${key.replace(":", "-")}`;

/** The post ID an external ID names, or null for another kind of asset. */
export const postIdOf = (externalId) => {
  const match = /^nodebb-post-(\d+)-(?:text|upload)-[0-9a-f]{16}$/.exec(externalId ?? "");
  return match ? Number(match[1]) : null;
};

export const authorIdOf = (uid) => `nodebb-user-${uid}`;
