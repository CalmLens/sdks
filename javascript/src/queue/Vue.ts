import {
  createReviewQueue,
  REVIEW_QUEUE_OPTION_NAMES,
  type ReviewQueueOptions,
  type ReviewQueueWidget,
  renderReviewQueuePreview,
} from "../ui/queue/Widget";
import { createWidgetComponent } from "../ui/VueWidget";

/**
 * Shows your reviewers one waiting item at a time, and records what they decide. It reads and
 * decides through your server, so no API key reaches the browser.
 */
export const CalmLensReviewQueue = /* @__PURE__ */ createWidgetComponent<
  ReviewQueueOptions,
  ReviewQueueWidget,
  "reload"
>({
  name: "queue",
  displayName: "CalmLensReviewQueue",
  optionNames: REVIEW_QUEUE_OPTION_NAMES,
  booleans: ["coverMedia"],
  create: createReviewQueue,
  methods: ["reload"],
  preview: renderReviewQueuePreview,
});
