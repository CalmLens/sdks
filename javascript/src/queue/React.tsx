"use client";

import {
  createReviewQueue,
  REVIEW_QUEUE_OPTION_NAMES,
  type ReviewQueueOptions,
  type ReviewQueueWidget,
  renderReviewQueuePreview,
} from "../ui/queue/Widget";
import { reviewQueueSheets } from "../ui/ReactStyleSheets";
import { createWidgetComponent, type WidgetProps } from "../ui/ReactWidget";

export type CalmLensReviewQueueHandle = Pick<ReviewQueueWidget, "reload">;
export type CalmLensReviewQueueProps = WidgetProps<ReviewQueueOptions>;

/**
 * Shows your reviewers one waiting item at a time, and records what they decide. It reads and
 * decides through your server, so no API key reaches the browser.
 */
export const CalmLensReviewQueue = /* @__PURE__ */ createWidgetComponent<
  ReviewQueueOptions,
  ReviewQueueWidget,
  keyof CalmLensReviewQueueHandle
>({
  name: "queue",
  displayName: "CalmLensReviewQueue",
  optionNames: REVIEW_QUEUE_OPTION_NAMES,
  create: createReviewQueue,
  methods: ["reload"],
  sheets: reviewQueueSheets,
  preview: renderReviewQueuePreview,
});
