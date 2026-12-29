"use client";

// The reviews widget's pieces, for a layout of your own: `CalmLensReviews.Root` and what goes in it.
import { createWidgetPieces } from "../ui/ReactPieces";
import { reviewSheets } from "../ui/ReactStyleSheets";
import { REVIEWS_OPTION_NAMES, type WidgetPost } from "../ui/reviews";
import {
  createReviewsPieces,
  reviewsPieces as preview,
  type ReviewsRootOptions,
  type ReviewsWidget,
  type ReviewsWidgetState,
} from "../ui/reviews/Widget";

export interface ReviewsItemProps {
  /** The review or reply it's for. Inside a list that draws each one itself, it's that one. */
  review?: WidgetPost;
}

type ReviewsAction =
  | "setDraft"
  | "submit"
  | "edit"
  | "cancelEdit"
  | "remove"
  | "like"
  | "reply"
  | "report"
  | "setSort"
  | "setFilters"
  | "loadMore"
  | "signIn"
  | "signOut"
  | "reload";

export type UseCalmLensReviewsResult = ReviewsWidgetState & Pick<ReviewsWidget, ReviewsAction>;

const created = /* @__PURE__ */ (() => {
  const { Root, piece, list, useWidget } = createWidgetPieces<
    ReviewsRootOptions,
    ReviewsWidgetState,
    ReviewsWidget,
    ReviewsAction
  >({
    name: "reviews",
    component: "CalmLensReviews",
    optionNames: [...REVIEWS_OPTION_NAMES, "initialPage"],
    create: createReviewsPieces,
    preview,
    sheets: reviewSheets,
    provide: ({ baseUrl, cdnBaseUrl }) => ({ baseUrl, cdnBaseUrl }),
    theme: ({ initialPage }) => initialPage?.thread.settings ?? {},
    actions: [
      "setDraft",
      "submit",
      "edit",
      "cancelEdit",
      "remove",
      "like",
      "reply",
      "report",
      "setSort",
      "setFilters",
      "loadMore",
      "signIn",
      "signOut",
      "reload",
    ],
  });
  const ofReview = {
    own: ["review"] as const,
    keyOf: ({ review }: ReviewsItemProps) => {
      if (!review)
        throw new Error("[calmlens] CalmLensReviews.Item needs a review, or a List around it");
      return review;
    },
  };
  return {
    useWidget,
    pieces: {
      /** Runs the reviews. It takes every option `CalmLensReviews` does, and your layout. */
      Root,
      Title: piece("title", "Title", "h2"),
      /** The average rating, as a number. */
      Average: piece("average", "Average", "span"),
      /** The average rating, or inside an `Item`, that review's. */
      Stars: piece<"span", ReviewsItemProps>("stars", "Stars", "span", {
        own: ["review"],
        keyOf: ({ review }) => review,
      }),
      /** How many reviews there are. */
      Count: piece("count", "Count", "p"),
      /** How many reviews gave each rating, to filter by. */
      Breakdown: piece("breakdown", "Breakdown", "ul"),
      /** Buttons for reviews with pictures, and from verified buyers. */
      Filters: piece("filters", "Filters", "div"),
      /** The order, to choose. */
      Sort: piece("sort", "Sort", "select"),
      SignIn: piece("sign-in", "SignIn", "button"),
      SignOut: piece("sign-out", "SignOut", "button"),
      /** Signs the reader in by email, once `SignIn` asks for it. */
      SignInForm: piece("sign-in-form", "SignInForm", "form"),
      /** That the reviews are loading, or couldn't load. */
      Status: piece("status", "Status", "div"),
      /** What was just done, such as that a review was posted. */
      Message: piece("message", "Message", "p"),
      /** Why the reader can't write a review: they aren't signed in, can't post, or it's closed. */
      Notice: piece("notice", "Notice", "p"),
      /** Writes a review, or changes the reader's own. Put the fields and `Submit` inside it. */
      Form: piece("form", "Form", "form"),
      RatingInput: piece("rating-input", "RatingInput", "div"),
      TitleInput: piece("title-input", "TitleInput", "input"),
      BodyInput: piece("body-input", "BodyInput", "textarea"),
      /** Why the review couldn't be posted. */
      Error: piece("error", "Error", "p"),
      Submit: piece("submit", "Submit", "button"),
      /** Stops changing a review. */
      Cancel: piece("cancel", "Cancel", "button"),
      /** The reader's own rating, with a button to change it. */
      OwnReview: piece("own-review", "OwnReview", "div"),
      /** The reviews. Its child can be a function that draws each one with `Item`. */
      List: list<"ol", WidgetPost>("list", "List", "ol", {
        item: "review",
        items: ({ reviews }) => reviews,
        idOf: ({ id }) => id,
      }),
      Empty: piece("empty", "Empty", "div"),
      LoadMore: piece("load-more", "LoadMore", "button"),
      /** A review and its replies, or inside `Replies`, a reply. */
      Item: piece<"li", ReviewsItemProps>("item", "Item", "li", ofReview),
      Avatar: piece<"img" | "span", ReviewsItemProps>(
        "avatar",
        "Avatar",
        ({ review }) => (review?.author.avatarUrl ? "img" : "span"),
        ofReview,
      ),
      /** Who wrote it, or that it was removed or deleted. */
      Author: piece<"span", ReviewsItemProps>("author", "Author", "span", ofReview),
      /** That its writer is a verified buyer. */
      Verified: piece<"span", ReviewsItemProps>("verified", "Verified", "span", ofReview),
      Time: piece<"span", ReviewsItemProps>("time", "Time", "span", ofReview),
      Headline: piece<"h3", ReviewsItemProps>("headline", "Headline", "h3", ofReview),
      Body: piece<"p", ReviewsItemProps>("body", "Body", "p", ofReview),
      Attachments: piece<"div", ReviewsItemProps>("attachments", "Attachments", "div", ofReview),
      /** What only its writer is told: that it's held, or partly hidden. */
      Note: piece<"p", ReviewsItemProps>("note", "Note", "p", ofReview),
      /** Marks a review as helpful. */
      Like: piece<"button", ReviewsItemProps>("like", "Like", "button", ofReview),
      Reply: piece<"button", ReviewsItemProps>("reply", "Reply", "button", ofReview),
      /** The box for a reply, once `Reply` is pressed. */
      ReplyForm: piece<"form", ReviewsItemProps>("reply-form", "ReplyForm", "form", ofReview),
      /** Puts the review in `Form`, to change. */
      Edit: piece<"button", ReviewsItemProps>("edit", "Edit", "button", ofReview),
      Delete: piece<"button", ReviewsItemProps>("delete", "Delete", "button", ofReview),
      Report: piece<"button", ReviewsItemProps>("report", "Report", "button", ofReview),
      /** Asks for a reason, once `Report` is pressed. */
      ReportForm: piece<"form", ReviewsItemProps>("report-form", "ReportForm", "form", ofReview),
      /** The replies to a review. Its child can be a function, as `List`'s. */
      Replies: list<"ol", WidgetPost, ReviewsItemProps>("replies", "Replies", "ol", {
        ...ofReview,
        item: "review",
        items: (_state, { review }) => review?.replies ?? [],
        idOf: ({ id }) => id,
      }),
      /** The link to CalmLens, on a project that shows it. */
      Branding: piece("branding", "Branding", "div"),
    },
  };
})();

export const reviewsPieces = /* @__PURE__ */ (() => created.pieces)();

/**
 * What the reviews around it show, and what can be done with them, for elements of your own. Use it
 * inside `CalmLensReviews.Root`.
 */
export const useCalmLensReviews = (): UseCalmLensReviewsResult =>
  created.useWidget("useCalmLensReviews");
