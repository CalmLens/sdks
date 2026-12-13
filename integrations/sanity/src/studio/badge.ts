import type { HoldDocument } from "../hold.js";

export interface BadgeDescription {
  label: string;
  title: string;
  color: "danger";
}

/** The badge a document shows while CalmLens holds it, or none. */
export const badgeFor = (hold: Pick<HoldDocument, "heldAt"> | null | undefined) =>
  hold
    ? ({
        label: "Held by CalmLens",
        title: `Unpublished by CalmLens on ${new Date(hold.heldAt).toLocaleString()}: your policy doesn't allow something in it, or it's waiting for review. It's published again once CalmLens allows it.`,
        color: "danger",
      } satisfies BadgeDescription)
    : null;
