import type { Asset } from "calmlens";

/**
 * What the integration does with content after CalmLens moderates it:
 * - `show`: publish it as the author asked.
 * - `hold`: keep it out of public view: unpublish the entry or asset, keeping its content as a draft.
 * - `pending`: no decision yet (media still processing); held until one arrives.
 */
export type Outcome = "show" | "hold" | "pending";

export interface OutcomeOptions {
  /** Whether age-restricted content is published. Contentful has no age check, so it is held by default. */
  ageRestricted: "show" | "hold";
}

/**
 * The outcome of an asset's decision. `limited` content is shown (CalmLens only asks for less
 * reach), a decision this integration doesn't know is held, and a failed classification is held so
 * nothing unmoderated is published.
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
