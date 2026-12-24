/**
 * The text the comments widget shows, keyed by name. `{name}` placeholders are filled in when
 * shown. Pass some or all of them as `messages` to change or translate them. Keys other than the
 * named ones are error codes, such as `thread/closed`, so any refusal can have its own.
 */
export interface CommentsMessages {
  /** The widget's accessible name; `{count}` is the number of comments. */
  title: string;
  commentCount: string;
  commentCountOne: string;
  loading: string;
  loadFailed: string;
  retry: string;
  empty: string;
  closed: string;
  disabled: string;
  /** The "Comments by CalmLens" link under the thread, and its accessible name. */
  poweredBy: string;
  sort: string;
  sortNewest: string;
  sortOldest: string;
  sortTop: string;
  loadMore: string;
  /** `{count}` is the number of replies not shown yet. */
  moreReplies: string;
  /** `moreReplies` when one reply isn't shown yet. */
  moreRepliesOne: string;
  composerLabel: string;
  composerPlaceholder: string;
  replyPlaceholder: string;
  post: string;
  posting: string;
  cancel: string;
  save: string;
  reply: string;
  /** `{name}` is the author of the comment replied to. */
  replyTo: string;
  edit: string;
  delete: string;
  deleteConfirm: string;
  /** Accessible label for a comment's overflow actions menu button. */
  moreActions: string;
  report: string;
  reportReason: string;
  reportSend: string;
  reported: string;
  like: string;
  /** `{count}` is the number of likes. */
  likes: string;
  edited: string;
  featured: string;
  /** Chip shown in the header of the author's own comment when shown with reduced reach. */
  limited: string;
  /** Shown to its author under a comment waiting for moderation. */
  pendingNote: string;
  /** Tooltip on the limited chip and announcement when posting a comment with reduced reach. */
  limitedNote: string;
  /** Shown to its author under a comment with words other people see as `****`. */
  maskedNote: string;
  /** Shown when moderation refused a comment just posted. */
  refused: string;
  /** An edit moderation refused: the comment keeps its earlier text. */
  editRefused: string;
  removedPlaceholder: string;
  deletedPlaceholder: string;
  posted: string;
  updated: string;
  deleted: string;
  /** Announced when comments arrive live; `{count}` is how many. */
  newComments: string;
  /** `newComments` for one comment. */
  newCommentsOne: string;
  signInPrompt: string;
  signIn: string;
  signOut: string;
  /** `{name}` is the signed-in commenter's name. */
  signedInAs: string;
  emailLabel: string;
  /** The title of the human check (at email sign-in, or before posting), a frame screen readers announce. */
  humanCheck: string;
  /** Shown above the human check when a reader must answer it before their comment posts. */
  humanCheckPrompt: string;
  /** Shown while waiting for a background human check before posting a comment. */
  humanCheckWaiting: string;
  /** Shown above the human check on the email sign-in form. */
  signInHumanCheckPrompt: string;
  sendCode: string;
  /** Secondary action on the email step for readers who already received a code. */
  haveCode: string;
  /** `{email}` is the address the code went to. */
  codeSent: string;
  /** Shown on the code step when the reader jumped straight there with an existing code. */
  codePrompt: string;
  codeLabel: string;
  nameLabel: string;
  verify: string;
  account: string;
  /** Label for the reply-email notifications toggle in the account menu. */
  replyEmails: string;
  downloadData: string;
  /** The heading of the commenter's own picture in their account. */
  avatar: string;
  /** Shown to the commenter while their picture is checked. */
  avatarPending: string;
  /** Shown to the commenter when moderation refused their picture. */
  avatarBlocked: string;
  /** The button that picks a new picture. */
  avatarChange: string;
  /** Shown while a new picture uploads. */
  avatarUploading: string;
  avatarRemove: string;
  avatarUpdated: string;
  /** The comment box's button that adds pictures or videos to the comment. */
  attach: string;
  /** The button that takes an attached file back out of the comment; `{name}` is the file's. */
  attachmentRemove: string;
  /** Shown while attached files upload. */
  attachmentUploading: string;
  /** Label for retrying a failed attachment upload; `{name}` is the file's name. */
  attachmentRetry: string;
  /** Error shown when a folder is dropped instead of files. */
  fileDirectory: string;
  /** Validation error shown when email address is missing or invalid. */
  emailInvalid: string;
  /** Validation error shown when sign-in code is missing. */
  codeInvalid: string;
  /** Validation error shown when submitting an empty comment or edit. */
  commentEmpty: string;
  /** A picture attached to a comment, for screen readers. */
  attachmentImage: string;
  /** A video attached to a comment, for screen readers. */
  attachmentVideo: string;
  deleteAccount: string;
  deleteAccountConfirm: string;
  /** The delete confirmation for a reader signed in through the site's own sign-in. */
  deleteAccountConfirmSso: string;
  accountDeleted: string;
  failed: string;
  /**
   * Shown in place of the comment box to a suspended reader; `{until}` is when the suspension
   * ends. A banned reader sees the `author/restricted` message.
   */
  restrictedUntil: string;
  [errorCode: string]: string;
}

export const DEFAULT_COMMENTS_MESSAGES: CommentsMessages = {
  title: "Comments",
  commentCount: "{count} comments",
  commentCountOne: "1 comment",
  loading: "Loading comments…",
  loadFailed: "Comments couldn't be loaded.",
  retry: "Try again",
  empty: "No comments yet. Start the conversation.",
  closed: "Comments are closed.",
  disabled: "Comments are turned off.",
  poweredBy: "Comments by CalmLens",
  sort: "Sort by",
  sortNewest: "Newest",
  sortOldest: "Oldest",
  sortTop: "Top",
  loadMore: "Show more comments",
  moreReplies: "Show {count} more replies",
  moreRepliesOne: "Show 1 more reply",
  composerLabel: "Write a comment",
  composerPlaceholder: "Join the conversation…",
  replyPlaceholder: "Write a reply…",
  post: "Post",
  posting: "Posting…",
  cancel: "Cancel",
  save: "Save",
  reply: "Reply",
  replyTo: "Reply to {name}",
  edit: "Edit",
  delete: "Delete",
  deleteConfirm: "Delete this comment?",
  moreActions: "More actions",
  report: "Report",
  reportReason: "Why should a moderator look at this? (optional)",
  reportSend: "Send report",
  reported: "Thanks. A moderator will take a look.",
  like: "Like",
  likes: "{count}",
  edited: "edited",
  featured: "Featured",
  limited: "Limited",
  pendingNote: "Only you can see this until it has been checked.",
  limitedNote: "Your comment is shown, but lower down.",
  maskedNote: "Some words are hidden from other people.",
  refused: "Your comment wasn't posted because it may break the community guidelines.",
  editRefused:
    "Your edit wasn't saved because it may break the community guidelines. Your comment keeps its earlier text.",
  removedPlaceholder: "This comment was removed.",
  deletedPlaceholder: "This comment was deleted.",
  posted: "Your comment was posted.",
  updated: "Your comment was updated.",
  deleted: "Your comment was deleted.",
  newComments: "{count} new comments",
  newCommentsOne: "1 new comment",
  signInPrompt: "Sign in to join the conversation.",
  signIn: "Sign in",
  signOut: "Sign out",
  signedInAs: "Signed in as {name}",
  emailLabel: "Email address",
  humanCheck: "Human check",
  humanCheckPrompt: "Confirm you're human to post your comment.",
  humanCheckWaiting: "Waiting for human check…",
  signInHumanCheckPrompt: "Confirm you're human to receive a sign-in code.",
  sendCode: "Email me a code",
  haveCode: "I already have a code",
  codeSent: "We sent a six-digit code to {email}.",
  codePrompt: "Enter the six-digit code sent to {email}.",
  codeLabel: "Code",
  nameLabel: "Display name",
  verify: "Sign in",
  account: "Your account",
  replyEmails: "Email me when someone replies",
  downloadData: "Download my data",
  avatar: "Profile picture",
  avatarPending: "Your picture is being checked. Others see your initial until then.",
  avatarBlocked: "This picture can't be used. Choose another one.",
  avatarChange: "Change picture",
  avatarUploading: "Uploading your picture…",
  avatarRemove: "Remove",
  avatarUpdated: "Your picture was updated.",
  attach: "Add pictures or videos",
  attachmentRemove: "Remove {name}",
  attachmentUploading: "Uploading your files…",
  attachmentRetry: "Retry {name}",
  fileDirectory: "Folders can’t be attached. Choose files inside the folder instead.",
  emailInvalid: "Enter a valid email address.",
  codeInvalid: "Enter the six-digit code.",
  commentEmpty: "Write a comment before posting.",
  attachmentImage: "Picture",
  attachmentVideo: "Video",
  deleteAccount: "Delete my account",
  deleteAccountConfirm:
    "Delete your account? Your comments will be removed and this can't be undone.",
  deleteAccountConfirmSso:
    "Delete your comments profile? Your comments and profile will be erased, and this can't be undone. You'll stay signed in to this site, and commenting again starts a new, empty profile.",
  accountDeleted: "Your account was deleted.",
  failed: "Something went wrong. Please try again.",
  "thread/closed": "This thread is closed to new comments.",
  "post/rate-limited": "You're commenting too quickly. Wait a minute and try again.",
  "author/restricted": "You can't comment on this site right now.",
  restrictedUntil: "You can't comment on this site until {until}.",
  "author/email-code-invalid": "That code isn't right, or it has expired.",
  "author/token-expired": "Your sign-in expired. Please sign in again.",
  "author/session-invalid": "Your sign-in expired. Please sign in again.",
  "author/session-required": "Sign in to comment.",
  "client-token/invalid": "We couldn't sign you in. Reload the page and try again.",
  "client-token/expired": "Your sign-in expired. Reload the page to sign in again.",
  "author-avatar/uploads-disabled": "This site doesn't let you upload a picture.",
  "post-attachments/disabled": "This site doesn't let you add pictures or videos.",
  "post-attachments/too-many": "A comment can have up to 4 pictures or videos.",
  "usage/free-uploads-exhausted": "Uploads are currently unavailable. Please try again later.",
  "turnstile/failed": "We couldn't check you're human. Please try again.",
};

/** The default messages with your replacements. */
export const resolveCommentsMessages = (overrides?: Partial<CommentsMessages>): CommentsMessages =>
  overrides
    ? ({ ...DEFAULT_COMMENTS_MESSAGES, ...overrides } as CommentsMessages)
    : DEFAULT_COMMENTS_MESSAGES;

/** Fills a message's `{name}` placeholders. */
export const formatCommentsMessage = (
  message: string,
  values: Record<string, string | number>,
): string =>
  message.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.hasOwn(values, name) ? String(values[name]) : match,
  );

/** The message for an API error code, or the general failure message. */
export const commentsErrorMessage = (messages: CommentsMessages, code: string | undefined) =>
  (code && Object.hasOwn(messages, code) ? messages[code] : undefined) ?? messages.failed;
