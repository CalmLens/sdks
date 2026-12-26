import {
  createReviewQueue,
  REVIEW_QUEUE_OPTION_NAMES,
  type ReviewQueueOptions,
  type ReviewQueueWidget,
  renderReviewQueuePreview,
} from "../ui/queue";
import { type HostedWidget, hostWidget } from "./Hosted";

export type { ReviewQueueOptions };
export type ReviewQueueHandle = Pick<ReviewQueueWidget, "reload">;

export const hostedReviewQueue: HostedWidget<ReviewQueueOptions, ReviewQueueHandle> =
  /* @__PURE__ */ hostWidget({
    name: "queue",
    optionNames: REVIEW_QUEUE_OPTION_NAMES,
    methods: ["reload"],
    preview: renderReviewQueuePreview,
    create: createReviewQueue,
  });
