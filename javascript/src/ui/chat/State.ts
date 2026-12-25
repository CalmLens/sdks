import type { AssetModerationStatus } from "../../client/CalmLensTypes";

/**
 * Where a message is: on its way to your server (`sending`), waiting for a decision (`held`),
 * delivered (`sent`), not allowed (`refused`) or not checked because of a fault (`failed`).
 */
export type ChatItemStatus = "sending" | "held" | "sent" | "refused" | "failed";

export interface ChatItemState {
  status: ChatItemStatus;
  covered: boolean;
}

/**
 * How the chat widget shows a message with this moderation decision. A limited message is
 * delivered, and covered for whoever receives it. So is an age-restricted one, when the person
 * receiving it has confirmed their age (`ageConfirmed`); otherwise it's refused. Anything without
 * a final decision is held, so it's safe to deliver only messages whose status is `sent`. A check
 * that failed has no decision: set `failed` yourself when the asset's `classification.status` is.
 */
export const chatItemState = (
  decision: AssetModerationStatus | null | undefined,
  { mine = false, ageConfirmed = false }: { mine?: boolean; ageConfirmed?: boolean } = {},
): ChatItemState => {
  switch (decision) {
    case "allowed":
      return { status: "sent", covered: false };
    case "limited":
      return { status: "sent", covered: !mine };
    case "age-restricted":
      return ageConfirmed
        ? { status: "sent", covered: !mine }
        : { status: "refused", covered: false };
    case "blocked":
    case "purged":
      return { status: "refused", covered: false };
    default:
      return { status: "held", covered: false };
  }
};
