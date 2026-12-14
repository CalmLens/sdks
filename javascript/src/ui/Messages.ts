import { getFileIcon, renderFileIconSvg } from "./FileIcons";
import type { WidgetIcons } from "./Icons";
import type { UploadControllerOptions, UploadItem, UploadSnapshot } from "./UploadController";

/** The size of a row's file-type icon, the same as an image preview. */
const FILE_ICON_SIZE = 40;

/**
 * The text the components show. Pass `messages` to any component to replace some or all of it,
 * for example to translate it. Keys other than the named ones are error codes, so you can give
 * any `CalmLensError` code its own message.
 */
export interface CalmLensMessages {
  dropzoneTitle: string;
  dropzoneTitleDragging: string;
  /** The picker button when the uploader takes one file. */
  chooseFile: string;
  /** The picker button with `multiple`. */
  chooseFiles: string;
  /** Replaces the picked file when the uploader takes one file. */
  chooseAnother: string;
  /** `{size}` is replaced with the largest accepted size, such as `20 MiB`. */
  maxFileSizeHint: string;
  /** Under a file waiting for `start()`. Empty by default, so the row shows only its size. */
  selected: string;
  queued: string;
  uploading: string;
  checking: string;
  /** Finished, when the uploader doesn't show decisions to the uploader. */
  submitted: string;
  pending: string;
  allowed: string;
  limited: string;
  "age-restricted": string;
  blocked: string;
  purged: string;
  failed: string;
  "file/not-accepted": string;
  "file/too-large": string;
  /**
   * In place of `file/too-large` and `upload/too-large` when the limit is known; `{size}` is
   * replaced with it, such as `20 MiB`.
   */
  tooLargeLimit: string;
  retry: string;
  /** `{name}` is replaced with the file name. */
  remove: string;
  /** `{name}` is replaced with the file name. */
  cancel: string;
  sensitiveTitle: string;
  sensitiveBody: string;
  reveal: string;
  /** The link that opens a document on its own, shown until the document viewer loads. */
  openDocument: string;
  /** The link to a website asset's page; `{host}` is replaced with its host. */
  openWebsite: string;
  /** React Native: opens a video or audio without `renderPlayer` in the device's player. */
  play: string;
  /** The label of a video's captions track, in the player's captions menu. */
  captions: string;
  /** React Native: opens a document, text, spreadsheet or website the component doesn't show. */
  open: string;
  unavailable: string;
  /** The uploader's button that opens the device's camera, on phones and tablets. */
  useCamera: string;
  /** The media picker's search box. */
  pickerSearch: string;
  /** The media picker's folder path, for screen readers. */
  pickerPath: string;
  /** The top of the media picker's folder path. */
  pickerAllFiles: string;
  /** The media picker's list of subfolders, for screen readers. */
  pickerFolders: string;
  /** The media picker's grid of files, for screen readers. */
  pickerFiles: string;
  pickerLoading: string;
  /** A folder with no files. */
  pickerEmpty: string;
  /** A search that found nothing. */
  pickerNoMatches: string;
  /** Loading couldn't finish; the error code's own message is used when there is one. */
  pickerFailed: string;
  pickerLoadMore: string;
  /** `{count}` is replaced with how many files are chosen. */
  pickerSelectedCount: string;
  pickerSelect: string;
  pickerCancel: string;
  /** The native media picker's buttons that add new files, for screen readers. */
  pickerAdd: string;
  /** The native media picker's button that opens the device's photo library. */
  pickerPhotoLibrary: string;
  /** The native media picker's button that opens the device's files, cloud drives included. */
  pickerBrowseFiles: string;
  /** A file the native media picker uploaded but can't offer: it isn't allowed for everyone, or it's elsewhere. */
  pickerUploadNotListed: string;
  /** The title of the uploader's human check frame, announced by screen readers. */
  humanCheck: string;
  /** Shown above the uploader's human check when a visitor must answer it before uploading. */
  humanCheckPrompt: string;
  [errorCode: string]: string;
}

export const DEFAULT_MESSAGES: CalmLensMessages = {
  dropzoneTitle: "Click to upload or drag and drop",
  dropzoneTitleDragging: "Drop to upload",
  chooseFile: "Select file",
  chooseFiles: "Select files",
  chooseAnother: "Choose another",
  maxFileSizeHint: "Up to {size}",
  selected: "",
  queued: "Waiting…",
  uploading: "Uploading…",
  checking: "Checking…",
  submitted: "Uploaded.",
  pending: "Uploaded. It will be shown once it has been checked.",
  allowed: "Uploaded.",
  limited: "Uploaded.",
  "age-restricted": "Uploaded. It will only be shown to people who can see sensitive content.",
  blocked: "This file can't be used because it may break our community guidelines.",
  purged: "This file can't be used because it breaks our community guidelines.",
  failed: "We couldn't upload this file. Please try again.",
  "file/not-accepted": "This type of file isn't accepted.",
  "file/too-large": "This file is too large.",
  "upload/too-large": "This file is too large.",
  tooLargeLimit: "This file is too large. Files can be up to {size}.",
  "uploader/origin-not-allowed": "Uploads aren't accepted from this page.",
  "upload/unsupported-type": "This type of file isn't accepted.",
  "uploader/daily-limit-reached": "You've reached today's upload limit. Try again tomorrow.",
  "upload-token/expired": "Your upload expired. Please try again.",
  humanCheck: "Human check",
  humanCheckPrompt: "Confirm you're human to upload.",
  "human-check/required": "We couldn't check you're human. Please try again.",
  "sdk/cancelled": "Cancelled.",
  retry: "Retry",
  remove: "Remove {name}",
  cancel: "Cancel {name}",
  sensitiveTitle: "Sensitive content",
  sensitiveBody: "This may not be suitable for everyone.",
  reveal: "View",
  openDocument: "Open document",
  openWebsite: "Open {host}",
  play: "Play",
  captions: "Captions",
  open: "Open",
  unavailable: "Unavailable",
  useCamera: "Use camera",
  pickerSearch: "Search files",
  pickerPath: "Folder",
  pickerAllFiles: "All files",
  pickerFolders: "Folders",
  pickerFiles: "Files",
  pickerLoading: "Loading…",
  pickerEmpty: "There are no files here yet.",
  pickerNoMatches: "No files match your search.",
  pickerFailed: "We couldn't load the files. Please try again.",
  pickerLoadMore: "Load more",
  pickerSelectedCount: "{count} selected",
  pickerSelect: "Select",
  pickerCancel: "Cancel",
  pickerAdd: "Add files",
  pickerPhotoLibrary: "Photo library",
  pickerBrowseFiles: "Browse files",
  pickerUploadNotListed: "Uploaded, but it can't be chosen here.",
  "picker/token-expired": "This picker has expired. Please reopen it.",
  "picker/token-invalid": "This picker can't show these files. Please reopen it.",
  "picker/rate-limited": "Too many requests. Please wait a minute and try again.",
};

export const resolveMessages = (overrides?: Partial<CalmLensMessages>): CalmLensMessages =>
  overrides ? ({ ...DEFAULT_MESSAGES, ...overrides } as CalmLensMessages) : DEFAULT_MESSAGES;

/** Fills `{name}`-style placeholders. */
export const formatMessage = (message: string, values: Record<string, string>): string =>
  message.replace(/\{(\w+)\}/g, (match, name: string) => values[name] ?? match);

/** The message for a file's current state. */
export const getUploadItemMessage = (item: UploadItem, messages: CalmLensMessages): string => {
  if (item.stage === "failed") {
    if (
      (item.errorCode === "file/too-large" || item.errorCode === "upload/too-large") &&
      item.limitBytes !== undefined
    )
      return formatMessage(messages.tooLargeLimit, { size: formatBytes(item.limitBytes) });
    return (item.errorCode && messages[item.errorCode]) || messages.failed;
  }
  if (item.stage === "complete" && item.refusal !== undefined)
    return item.refusal || messages.failed;
  if (item.stage === "complete") return messages[item.status ?? "submitted"] ?? messages.submitted;
  return messages[item.stage];
};

/** How a finished file turned out, for styling: `accepted`, `restricted` or `rejected`. */
export const getUploadItemOutcome = (
  item: UploadItem,
): "accepted" | "restricted" | "rejected" | undefined => {
  if (item.stage === "failed") return "rejected";
  if (item.stage !== "complete") return undefined;
  if (item.refusal !== undefined) return "rejected";
  if (item.status === "blocked" || item.status === "purged") return "rejected";
  return item.status === "age-restricted" ? "restricted" : "accepted";
};

/**
 * A byte count for people, such as `1.2 MiB`: binary units, labelled as such, the unit of every
 * CalmLens size limit.
 */
export const formatBytes = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KiB", "MiB", "GiB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value >= 10 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
};

/** Everything a file's row shows, worked out once for every framework's uploader. */
export interface UploadItemView {
  message: string;
  outcome?: "accepted" | "restricted" | "rejected";
  busy: boolean;
  /** Sent bytes from 0 to 100, or `undefined` for an indeterminate bar while checking. */
  progressPercent?: number;
  canRetry: boolean;
  /**
   * The remove button's accessible name: cancel while the file is busy, when the button cancels
   * the upload and keeps its row to retry.
   */
  removeLabel: string;
  /** The file-type icon shown when there is no image preview, as SVG markup. */
  fileIcon: string;
  size: string;
}

/**
 * Whether a file is still waiting, uploading or being checked. Its row's remove button then
 * cancels it, keeping the row so it can be retried.
 */
export const isUploadItemBusy = (item: Pick<UploadItem, "stage">): boolean =>
  item.stage === "queued" || item.stage === "uploading" || item.stage === "checking";

export const describeUploadItem = (
  item: UploadItem,
  messages: CalmLensMessages,
  icons?: WidgetIcons,
): UploadItemView => {
  const busy = isUploadItemBusy(item);
  return {
    message: getUploadItemMessage(item, messages),
    outcome: getUploadItemOutcome(item),
    busy,
    progressPercent:
      item.stage === "uploading" && item.progress !== null
        ? Math.round(item.progress * 100)
        : undefined,
    canRetry: item.stage === "failed" && !item.errorCode?.startsWith("file/"),
    removeLabel: formatMessage(busy ? messages.cancel : messages.remove, { name: item.file.name }),
    fileIcon: item.previewUrl
      ? ""
      : renderFileIconSvg(getFileIcon(item.file), FILE_ICON_SIZE, icons),
    size: formatBytes(item.file.size),
  };
};

/** The hint under the drop zone's title, or `undefined` without a size limit. */
export const getDropzoneHint = (messages: CalmLensMessages, maxFileSize?: number) =>
  maxFileSize === undefined
    ? undefined
    : formatMessage(messages.maxFileSizeHint, { size: formatBytes(maxFileSize) });

/** What an uploader shows around its file list, worked out once for every framework. */
export interface UploaderView {
  /**
   * Whether to show the drop zone. An uploader that takes one file swaps it for the file's row,
   * with a button to choose another, once a file is picked.
   */
  showDropzone: boolean;
  chooseLabel: string;
  hint?: string;
}

export const describeUploader = (
  snapshot: UploadSnapshot,
  options: Pick<UploadControllerOptions, "multiple" | "maxFileSize">,
  messages: CalmLensMessages,
): UploaderView => ({
  showDropzone: Boolean(options.multiple) || snapshot.items.length === 0,
  chooseLabel: options.multiple ? messages.chooseFiles : messages.chooseFile,
  hint: getDropzoneHint(messages, options.maxFileSize),
});
