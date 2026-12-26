import { type AttachableWidget, createElementWidget } from "../ui/Attach";
import { createWidgetElement } from "../ui/ElementWidget";
import {
  createReviewQueue,
  REVIEW_QUEUE_OPTION_NAMES,
  type ReviewQueueOptions,
  type ReviewQueueWidget,
  renderReviewQueuePreview,
} from "../ui/queue/Widget";
import { serverRoot } from "../ui/ServerTheme";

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

/** The review queue, for `attach`. */
export const reviewQueueWidget: AttachableWidget<ReviewQueueOptions, CalmLensReviewQueueElement> =
  /* @__PURE__ */ createElementWidget({
    name: "review-queue",
    element: CalmLensReviewQueueElement,
    optionNames: REVIEW_QUEUE_OPTION_NAMES,
    preview: renderReviewQueuePreview,
    root: (options) => serverRoot("queue", options),
  });
