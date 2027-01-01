/** The text the review queue shows. `{count}`, `{date}` and `{name}` are filled in when shown. */
export interface ReviewQueueMessages {
  label: string;
  loading: string;
  loadFailed: string;
  retry: string;
  emptyTitle: string;
  empty: string;
  refresh: string;
  waiting: string;
  waitingMore: string;
  author: string;
  queued: string;
  reason: string;
  sampled: string;
  uncertain: string;
  reported: string;
  held: string;
  reportNote: string;
  categories: string;
  current: string;
  context: string;
  covered: string;
  reveal: string;
  noPreview: string;
  openFile: string;
  allowed: string;
  limited: string;
  "age-restricted": string;
  blocked: string;
  purged: string;
  /** The question above the decisions. */
  decide: string;
  /** The label of each decision's button. */
  decideAllowed: string;
  decideLimited: string;
  decideAgeRestricted: string;
  decideBlocked: string;
  note: string;
  noteHint: string;
  noteRequired: string;
  skip: string;
  decided: string;
  decideFailed: string;
  [key: string]: string;
}

export const DEFAULT_REVIEW_QUEUE_MESSAGES: ReviewQueueMessages = {
  label: "Review queue",
  loading: "Loading…",
  loadFailed: "We couldn't load the queue.",
  retry: "Try again",
  emptyTitle: "Nothing to review",
  empty: "New items appear here when they need a decision.",
  refresh: "Check again",
  waiting: "{count} waiting",
  waitingMore: "More than {count} waiting",
  author: "Posted by",
  queued: "Waiting since",
  reason: "Why it's here",
  sampled: "Routine check",
  uncertain: "The decision was close",
  reported: "Someone reported it",
  held: "Held for review",
  policy: "Your policy asks for a check",
  reportNote: "What they said",
  categories: "Found in it",
  current: "Decision now",
  context: "Earlier in the conversation",
  covered: "This may be upsetting to look at.",
  reveal: "Show it",
  noPreview: "There's no preview of this item.",
  openFile: "Open file",
  allowed: "Allowed",
  limited: "Limited",
  "age-restricted": "Age-restricted",
  blocked: "Blocked",
  purged: "Purged",
  decide: "What should happen to it?",
  decideAllowed: "Allow",
  decideLimited: "Limit",
  decideAgeRestricted: "Age-restrict",
  decideBlocked: "Block",
  note: "Note",
  noteHint: "Needed when you change the decision.",
  noteRequired: "Say why you're changing the decision.",
  skip: "Skip for now",
  decided: "Decision saved.",
  decideFailed: "We couldn't save that decision. Try again.",
};
