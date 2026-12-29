"use client";

// The review queue's pieces, for a layout of your own: `CalmLensReviewQueue.Root` and what goes in it.
import type { ReviewQueueDecision } from "../ui/queue/Item";
import {
  createReviewQueue,
  reviewQueuePieces as preview,
  REVIEW_QUEUE_OPTION_NAMES,
  type ReviewQueueOptions,
  type ReviewQueueState,
  type ReviewQueueWidget,
} from "../ui/queue/Widget";
import { createWidgetPieces } from "../ui/ReactPieces";
import { reviewQueueSheets } from "../ui/ReactStyleSheets";

export interface ReviewQueueDecideProps {
  /** The decision it makes. Inside `Decisions` that draws each one itself, it's that one. */
  decision?: ReviewQueueDecision;
}

type ReviewQueueAction = "reload" | "decide" | "skip" | "reveal" | "setNote";

export type UseCalmLensReviewQueueResult = ReviewQueueState &
  Pick<ReviewQueueWidget, ReviewQueueAction>;

const created = /* @__PURE__ */ (() => {
  const { Root, piece, list, useWidget } = createWidgetPieces<
    ReviewQueueOptions,
    ReviewQueueState,
    ReviewQueueWidget,
    ReviewQueueAction
  >({
    name: "queue",
    component: "CalmLensReviewQueue",
    optionNames: REVIEW_QUEUE_OPTION_NAMES,
    create: createReviewQueue,
    preview,
    sheets: reviewQueueSheets,
    actions: ["reload", "decide", "skip", "reveal", "setNote"],
  });
  return {
    useWidget,
    pieces: {
      /** Runs the queue. It takes every option `CalmLensReviewQueue` does, and your layout. */
      Root,
      /** How many items are waiting. It takes the focus when the next item shows. */
      Title: piece("title", "Title", "h2"),
      /** Puts the item at the back, when others are waiting. */
      Skip: piece("skip", "Skip", "button"),
      /** Earlier posts the item answers. */
      Context: piece("context", "Context", "section"),
      /** The item itself: its text, picture, video, sound or file, or the cover over it. */
      Content: piece("content", "Content", "div"),
      /** Who wrote it, why it's waiting and what moderation found. */
      Facts: piece("facts", "Facts", "dl"),
      /** The box for the reviewer's note. */
      Note: piece("note", "Note", "textarea"),
      /** That changing a decision needs a note. */
      NoteHint: piece("note-hint", "NoteHint", "p"),
      /** Why a decision wasn't recorded. */
      Error: piece("error", "Error", "p"),
      /** The decisions to choose from. Its child can be a function that draws each with `Decide`. */
      Decisions: list<"div", ReviewQueueDecision>("decisions", "Decisions", "div", {
        item: "decision",
        items: ({ decisions }) => decisions,
        idOf: (decision) => decision,
      }),
      Decide: piece<"button", ReviewQueueDecideProps>("decide", "Decide", "button", {
        own: ["decision"],
        keyOf: ({ decision }) => {
          if (!decision)
            throw new Error(
              "[calmlens] CalmLensReviewQueue.Decide needs a decision, or Decisions around it",
            );
          return decision;
        },
      }),
      /** That the queue is loading, empty or couldn't be read, and the button to read it again. */
      Status: piece("status", "Status", "div"),
      /** Tells a screen reader that a decision was recorded. */
      Announcement: piece("announcement", "Announcement", "p"),
    },
  };
})();

export const reviewQueuePieces = /* @__PURE__ */ (() => created.pieces)();

/**
 * What the review queue around it shows, and what can be done with it, for elements of your own.
 * Use it inside `CalmLensReviewQueue.Root`.
 */
export const useCalmLensReviewQueue = (): UseCalmLensReviewQueueResult =>
  created.useWidget("useCalmLensReviewQueue");
