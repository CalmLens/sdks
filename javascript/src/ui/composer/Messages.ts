/**
 * The text the composer widget shows, keyed by name. `{name}` placeholders are filled in when
 * shown. Pass some or all of them as `messages` to change or translate them.
 */
export interface ComposerMessages {
  /** Accessible name for the composer form and textarea when no explicit `label` is passed. */
  label: string;
  /** Default placeholder text when no explicit `placeholder` is passed. */
  placeholder: string;
  /** Default submit button label when no explicit `submitLabel` is passed. */
  submit: string;
  /** Accessible label on the submit button while submitting. */
  submitting: string;
  /** Default cancel button label when `onCancel` is set without `cancelLabel`. */
  cancel: string;
  /** Accessible label for the attachment picker button. */
  attach: string;
  /** Accessible label for removing an attachment; `{name}` is the file's name. */
  attachmentRemove: string;
  /** Accessible label for retrying a failed attachment; `{name}` is the file's name. */
  attachmentRetry: string;
  /** Screen-reader status announced while attachments are uploading. */
  attachmentUploading: string;
  /** Validation error shown when submitting an empty draft without attachments. */
  empty: string;
  /** Validation error shown when too many attachments are picked. */
  tooManyAttachments: string;
  /** Error shown when a picked file doesn't match `accept`. */
  fileNotAccepted: string;
  /** Error shown when a picked file exceeds `maxFileSizeInBytes`. */
  fileTooLarge: string;
  /** Error shown when a folder is dropped instead of individual files. */
  fileDirectory: string;
  /** Fallback error when an attachment fails to upload. */
  uploadFailed: string;
  /** Fallback error when `onSubmit` or upload fails without a message. */
  submitFailed: string;
  [key: string]: string;
}

export const DEFAULT_COMPOSER_MESSAGES: ComposerMessages = {
  label: "Write a post",
  placeholder: "Write something…",
  submit: "Post",
  submitting: "Posting…",
  cancel: "Cancel",
  attach: "Add image or video",
  attachmentRemove: "Remove {name}",
  attachmentRetry: "Retry {name}",
  attachmentUploading: "Uploading attachments…",
  empty: "Write something or attach a file.",
  tooManyAttachments: "Too many attachments.",
  fileNotAccepted: "That file type isn’t supported.",
  fileTooLarge: "That file is too large.",
  fileDirectory: "Folders can’t be attached. Choose files inside the folder instead.",
  uploadFailed: "Attachment couldn’t be uploaded.",
  submitFailed: "Couldn’t send. Try again.",
};

export const resolveComposerMessages = (
  overrides?: Partial<ComposerMessages>,
): ComposerMessages => {
  const result: ComposerMessages = { ...DEFAULT_COMPOSER_MESSAGES };
  if (!overrides) return result;
  for (const [key, value] of Object.entries(overrides)) {
    if (value !== undefined) result[key] = value;
  }
  return result;
};

export const formatComposerMessage = (
  template: string,
  values: Record<string, string | number>,
): string => template.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? `{${key}}`));
