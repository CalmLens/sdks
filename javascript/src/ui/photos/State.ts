import type { AssetModerationStatus } from "../../client/CalmLensTypes";

export type EditorPhotoStatus = "checking" | "accepted" | "refused";

/**
 * How the photo editor shows a photo with this moderation decision. A check that failed has no
 * decision: set `refused` yourself when the asset's `classification.status` is `failed`.
 */
export const editorPhotoStatus = (
  decision: AssetModerationStatus | null | undefined,
): EditorPhotoStatus => {
  switch (decision) {
    case "allowed":
    case "limited":
      return "accepted";
    case "age-restricted":
    case "blocked":
    case "purged":
      return "refused";
    default:
      return "checking";
  }
};
