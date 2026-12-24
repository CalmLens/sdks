import { commentsErrorMessage, formatCommentsMessage } from "../comments/Messages";

export interface ReviewsMessages {
  title: string;
  reviewCountOne: string;
  reviewCount: string;
  loading: string;
  loadError: string;
  retry: string;
  empty: string;
  closed: string;
  writeReview: string;
  editYourReview: string;
  yourReview: string;
  reviewSubmitted: string;
  reviewPending: string;
  reviewRemoved: string;
  reviewUpdated: string;
  ratingLabel: string;
  ratingRequired: string;
  starLabelOne: string;
  starLabelMany: string;
  ratingValueLabel: string;
  outOfFive: string;
  noRatings: string;
  titleLabel: string;
  titlePlaceholder: string;
  bodyLabel: string;
  bodyPlaceholder: string;
  submit: string;
  saveChanges: string;
  cancel: string;
  edit: string;
  delete: string;
  deleteConfirm: string;
  reply: string;
  replies: string;
  replyPlaceholder: string;
  postReply: string;
  report: string;
  reportPlaceholder: string;
  reportSubmitted: string;
  verified: string;
  helpful: string;
  helpfulCount: string;
  filterLabel: string;
  allRatings: string;
  withMedia: string;
  verifiedOnly: string;
  clearFilters: string;
  noMatches: string;
  sortLabel: string;
  sortNewest: string;
  sortTop: string;
  sortHighest: string;
  sortLowest: string;
  signIn: string;
  signInToReview: string;
  signOut: string;
  emailPrompt: string;
  emailPlaceholder: string;
  sendCode: string;
  haveCode: string;
  codePlaceholder: string;
  namePlaceholder: string;
  verifyCode: string;
  back: string;
  loadMore: string;
  edited: string;
  pending: string;
  /** Shown to its author under a review with words other people see as `****`. */
  maskedNote: string;
  removedPlaceholder: string;
  deletedPlaceholder: string;
  featured: string;
  attach: string;
  uploading: string;
  attachmentRemoved: string;
  restrictedSuspended: string;
  restrictedBanned: string;
  branding: string;
  brandingLabel: string;
  [key: string]: string;
}

export const DEFAULT_REVIEWS_MESSAGES: ReviewsMessages = {
  title: "Reviews",
  reviewCountOne: "{count} review",
  reviewCount: "{count} reviews",
  loading: "Loading reviews…",
  loadError: "Couldn’t load reviews.",
  retry: "Try again",
  empty: "No reviews yet. Be the first to review this.",
  closed: "This item is closed to new reviews.",
  writeReview: "Write a review",
  editYourReview: "Edit your review",
  yourReview: "Your review",
  reviewSubmitted: "Review posted.",
  reviewPending: "Your review is waiting for approval.",
  reviewRemoved: "Your review couldn’t be published under this site’s guidelines.",
  reviewUpdated: "Review updated.",
  ratingLabel: "Rating",
  ratingRequired: "Choose a star rating from 1 to 5.",
  starLabelOne: "{count} star",
  starLabelMany: "{count} stars",
  ratingValueLabel: "{rating} out of 5 stars",
  outOfFive: "{average} out of 5",
  noRatings: "No ratings yet",
  titleLabel: "Headline (optional)",
  titlePlaceholder: "Sum up your review",
  bodyLabel: "Review",
  bodyPlaceholder: "Share what you liked or didn’t like…",
  submit: "Post review",
  saveChanges: "Save changes",
  cancel: "Cancel",
  edit: "Edit",
  delete: "Delete",
  deleteConfirm: "Delete your review?",
  reply: "Reply",
  replies: "Replies",
  replyPlaceholder: "Write a reply…",
  postReply: "Post reply",
  report: "Report",
  reportPlaceholder: "Why are you reporting this? (optional)",
  reportSubmitted: "Reported for review.",
  verified: "Verified",
  helpful: "Helpful",
  helpfulCount: "Helpful ({count})",
  filterLabel: "Filter reviews",
  allRatings: "All ratings",
  withMedia: "With photos",
  verifiedOnly: "Verified",
  clearFilters: "Clear filters",
  noMatches: "No reviews match these filters.",
  sortLabel: "Sort by",
  sortNewest: "Most recent",
  sortTop: "Most helpful",
  sortHighest: "Highest rated",
  sortLowest: "Lowest rated",
  signIn: "Sign in",
  signInToReview: "Sign in to write a review.",
  signOut: "Sign out",
  emailPrompt: "Enter your email to get a sign-in code.",
  emailPlaceholder: "you@example.com",
  sendCode: "Send code",
  haveCode: "I already have a code",
  codePlaceholder: "6-digit code",
  namePlaceholder: "Display name",
  verifyCode: "Sign in",
  back: "Back",
  loadMore: "Load more reviews",
  edited: "Edited",
  pending: "Pending approval",
  maskedNote: "Some words are hidden from other people.",
  removedPlaceholder: "This review was removed.",
  deletedPlaceholder: "This review was deleted.",
  featured: "Featured",
  attach: "Attach photo or video",
  uploading: "Uploading…",
  attachmentRemoved: "Remove attachment",
  restrictedSuspended: "Your account is temporarily unable to post.",
  restrictedBanned: "Your account can’t post here.",
  branding: "Reviews by CalmLens",
  brandingLabel: "Reviews by CalmLens",
};

export const resolveReviewsMessages = (overrides?: Partial<ReviewsMessages>): ReviewsMessages =>
  overrides
    ? ({ ...DEFAULT_REVIEWS_MESSAGES, ...overrides } as ReviewsMessages)
    : DEFAULT_REVIEWS_MESSAGES;

export const formatReviewsMessage = (
  template: string,
  values: Record<string, string | number> = {},
): string => formatCommentsMessage(template, values);

export const reviewsErrorMessage = (error: unknown, messages: ReviewsMessages): string => {
  const code =
    typeof error === "object" && error !== null && "code" in error && typeof error.code === "string"
      ? error.code
      : undefined;
  return commentsErrorMessage(messages as never, code) ?? messages.loadError;
};
