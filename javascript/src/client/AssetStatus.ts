import type { Asset } from "./CalmLensTypes";

/** Read the decision in force and processing state without changing a serialised asset. */
export function assetStatus(asset: Pick<Asset, "classification">) {
  const { status, moderation } = asset.classification;
  return {
    decision: moderation.decision,
    isProcessing: status === "queued" || status === "processing",
  };
}

export type DeliveryResource = "rendered" | "preview" | "hls";

/** Resource preparation is independent of whether a particular viewer may access it. */
export function deliveryState(asset: Asset, resource: DeliveryResource) {
  const { decision } = assetStatus(asset);
  const { classification, content } = asset;
  if (
    classification.status === "failed" ||
    content.status === "removed" ||
    decision === "blocked" ||
    decision === "purged"
  )
    return "unavailable";
  if (resource === "hls") return content.hls?.status ?? "unknown";
  return content[resource] != null ? "ready" : "preparing";
}
