import type { CustomElementAttributes } from "../ui/ElementUtils";
import { createWidgetElement } from "../ui/ElementWidget";
import {
  createReviewQueue,
  REVIEW_QUEUE_OPTION_NAMES,
  type ReviewQueueOptions,
  type ReviewQueueWidget,
} from "../ui/queue/Widget";

/**
 * `<calmlens-review-queue>`. Shows your reviewers one waiting item at a time, and records what
 * they decide. It reads and decides through your server, so no API key reaches the browser. Set
 * its options as properties, or as attributes for text, numbers and switches.
 */
export const CalmLensReviewQueueElement = /* @__PURE__ */ createWidgetElement<
  ReviewQueueOptions,
  ReviewQueueWidget,
  "reload"
>({
  optionNames: REVIEW_QUEUE_OPTION_NAMES,
  attributes: { noteMaxLength: "number" },
  required: ["load", "onDecide"],
  create: createReviewQueue,
  methods: ["reload"],
});
export type CalmLensReviewQueueElement = InstanceType<typeof CalmLensReviewQueueElement>;

if (typeof customElements !== "undefined" && !customElements.get("calmlens-review-queue"))
  customElements.define("calmlens-review-queue", CalmLensReviewQueueElement);

declare global {
  interface HTMLElementTagNameMap {
    "calmlens-review-queue": CalmLensReviewQueueElement;
  }
  namespace JSX {
    interface IntrinsicElements {
      "calmlens-review-queue": CustomElementAttributes<Partial<ReviewQueueOptions>>;
    }
  }
}
