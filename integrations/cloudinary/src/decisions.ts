import type { Asset } from "calmlens";

/**
 * What the integration does with content after CalmLens moderates it:
 * - `show`: approve the asset in Cloudinary and clear any hold tag or access restriction.
 * - `hold`: mark the asset rejected in Cloudinary and tag it as held.
 * - `pending`: no decision yet (media still processing); held until one arrives.
 */
export type Outcome = "show" | "hold" | "pending";

export interface OutcomeOptions {
  /** Whether age-restricted content is allowed. Cloudinary has no age check, so it is held by default. */
  ageRestricted: "show" | "hold";
}

/**
 * The outcome of an asset's decision. `limited` content is shown (CalmLens only asks for less
 * reach), a decision this integration doesn't know is held, and a failed classification is held so
 * nothing unmoderated stays approved.
 */
export const outcomeOf = (asset: Asset, options: OutcomeOptions): Outcome => {
  const { status, moderation } = asset.classification;
  if (status === "failed") return "hold";
  switch (moderation.decision) {
    case null:
    case undefined:
      return "pending";
    case "allowed":
    case "limited":
      return "show";
    case "age-restricted":
      return options.ageRestricted;
    default:
      return "hold";
  }
};
