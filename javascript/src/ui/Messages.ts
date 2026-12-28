import { isUploadItemBusy } from "./FileAccept";
import { getFileIcon, renderFileIconSvg } from "./FileIcons";
import type { WidgetIcons } from "./Icons";
import type { UploadControllerOptions, UploadItem, UploadSnapshot } from "./UploadController";
import { formatMessage, mergeText } from "./WidgetText";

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
  "file/too-many": string;
  "file/too-many-one": string;
  "file/directory": string;
  /**
   * In place of `file/too-large` and `upload/too-large` when the limit is known; `{size}` is
   * replaced with it, such as `20 MiB`.
   */
  tooLargeLimit: string;
  retry: string;
  /** `{name}` is replaced with the file name. */
  retryFile: string;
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
  /** Plays audio, on its waveform's button. */
  play: string;
  pause: string;
  /** The slider that moves through audio, for screen readers. */
  audioPosition: string;
  /** Where audio is, for screen readers: `{time}` of `{duration}`, such as `0:32 of 3:24`. */
  audioTime: string;
  /** Turns the sound on, for audio that starts muted. */
  unmute: string;
  audioFailed: string;
  /** The handle at the start of the part that plays, for screen readers. */
  clipStart: string;
  /** The handle at the end of the part that plays, for screen readers. */
  clipEnd: string;
  /** The label of a video's captions track, in the player's captions menu. */
  captions: string;
  /** React Native: opens a document, text, spreadsheet or website the component doesn't show. */
  open: string;
  unavailable: string;
  /** The uploader's button that opens the device's camera, on phones and tablets. */
  useCamera: string;
  /** The media picker's search box. */
  pickerSearch: string;
  /** The media picker's search box when inside a subfolder; `{folder}` is replaced with the folder name. */
  pickerSearchFolder: string;
  /** The media picker's folder path, for screen readers. */
  pickerPath: string;
  /** The top of the media picker's folder path. */
  pickerAllFiles: string;
  /** The media picker's list of subfolders, for screen readers. */
  pickerFolders: string;
  /** The media picker's grid of files, for screen readers; also used for plural item counts. */
  pickerFiles: string;
  /** Singular label when one file is loaded in the media picker. */
  pickerFile: string;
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
  /** The uploader's crop step, for screen readers. */
  cropTitle: string;
  /** The part of the image that is kept, for screen readers: says which keys change it. */
  cropArea: string;
  /** The crop step's choice of shape, for screen readers. */
  cropShape: string;
  /** The rectangle, where its proportions are fixed. */
  cropRectangle: string;
  /** A rectangle of any proportions. */
  cropFree: string;
  cropSquare: string;
  cropCircle: string;
  /** Turns the image a quarter clockwise. */
  cropRotate: string;
  /** Mirrors the image left to right. */
  cropFlip: string;
  cropZoom: string;
  cropReset: string;
  /** Finishes cropping, which uploads the image unless `autoUpload` is off. */
  cropConfirm: string;
  cropCancel: string;
  /** In a cropper on its own, for an image the browser can't show. */
  cropFailed: string;
  /** The title of the uploader's human check frame, announced by screen readers. */
  humanCheck: string;
  /** Shown above the uploader's human check when a visitor must answer it before uploading. */
  humanCheckPrompt: string;
  /** Shown on a file row while waiting on a non-interactive human check before uploading. */
  humanCheckWaiting: string;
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
  "file/too-many": "You can upload up to {limit} files at once.",
  "file/too-many-one": "Only one file can be uploaded at a time.",
  "file/directory": "Folders can't be uploaded. Please choose individual files.",
  "file/undecodable-content":
    "This file couldn't be read because it's corrupt or damaged. Choose another file.",
  "file/unsupported-format":
    "This file's format isn't supported. Convert it or choose another file.",
  "file/duration-limit":
    "This audio or video is longer than allowed. Trim it or choose a shorter file.",
  "file/resolution-limit":
    "This video is larger than the maximum resolution. Re-encode it smaller or choose another file.",
  "file/multiple-tracks":
    "This file has more than one audio or video track. Keep one of each and choose another file.",
  "file/type-mismatch": "This file's contents don't match its file type. Choose another file.",
  "file/too-many-items":
    "This file has more embedded media than can be checked. Split it into smaller files.",
  "face-detection/too-few":
    "We couldn't see a face clearly in this photo. Choose one where the face is easy to see.",
  "face-detection/too-many":
    "This photo shows too many people. Choose one with fewer people in it.",
  "face-detection/not-evaluated": "We couldn't check this photo. Please try again.",
  "upload/too-large": "This file is too large.",
  tooLargeLimit: "This file is too large. Files can be up to {size}.",
  "uploader/origin-not-allowed": "Uploads aren't accepted from this page.",
  "upload/unsupported-type": "This type of file isn't accepted.",
  "uploader/daily-limit-reached": "You've reached today's upload limit. Try again tomorrow.",
  "usage/free-uploads-exhausted": "Uploads are currently unavailable. Please try again later.",
  "usage/media-limit":
    "Today's limit for long audio and video has been reached. Please try again later.",
  "usage/uploads-paused": "Uploads are currently unavailable. Please try again later.",
  "client-token/expired": "Your upload expired. Please try again.",
  "client-token/invalid": "This token can't be used here. Please try again.",
  "client-token/used": "This upload token has already been used. Please try again.",
  "client-token/missing": "Missing client token.",
  "client-token/refused": "Could not get a client token. Please try again.",
  humanCheck: "Human check",
  humanCheckPrompt: "Confirm you're human to upload.",
  humanCheckWaiting: "Waiting for human check…",
  "human-check/required": "We couldn't check you're human. Please try again.",
  "sdk/cancelled": "Cancelled.",
  retry: "Retry",
  retryFile: "Retry {name}",
  remove: "Remove {name}",
  cancel: "Cancel {name}",
  sensitiveTitle: "Sensitive content",
  sensitiveBody: "This may not be suitable for everyone.",
  reveal: "View",
  openDocument: "Open document",
  openWebsite: "Open {host}",
  play: "Play",
  pause: "Pause",
  audioPosition: "Position",
  audioTime: "{time} of {duration}",
  unmute: "Turn sound on",
  audioFailed: "This can't be played.",
  clipStart: "Clip start",
  clipEnd: "Clip end",
  captions: "Captions",
  open: "Open",
  unavailable: "Unavailable",
  useCamera: "Use camera",
  pickerSearch: "Search files",
  pickerSearchFolder: "Search in {folder}",
  pickerPath: "Folder",
  pickerAllFiles: "All files",
  pickerFolders: "Folders",
  pickerFile: "File",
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
  pickerCrop: "Crop",
  pickerCropped: "Cropped",
  pickerEdit: "Edit details",
  pickerFileName: "Name",
  pickerAltText: "Alt text",
  pickerSave: "Save",
  pickerDelete: "Delete",
  pickerDeleteTitle: "Delete {name}?",
  pickerDeleteBody: "It will stop showing everywhere it's used.",
  pickerChangeFailed: "We couldn't make this change. Please try again.",
  cropTitle: "Crop image",
  cropArea: "Selected area. Move it with the arrow keys, or hold Shift to resize it.",
  cropShape: "Shape",
  cropRectangle: "Rectangle",
  cropFree: "Free",
  cropSquare: "Square",
  cropCircle: "Circle",
  cropRotate: "Rotate",
  cropFlip: "Flip",
  cropZoom: "Zoom",
  cropReset: "Reset",
  cropConfirm: "Done",
  cropCancel: "Cancel",
  cropFailed: "This image can't be shown.",
  "picker/rate-limited": "Too many requests. Please wait a minute and try again.",
};

export const resolveMessages = (overrides?: Partial<CalmLensMessages>): CalmLensMessages =>
  mergeText(DEFAULT_MESSAGES, overrides);

export { formatMessage };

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
  // Moderation's own message comes first: a blocked photo is reported as blocked.
  if (
    item.stage === "complete" &&
    item.unmetRequirement &&
    item.status !== "blocked" &&
    item.status !== "purged"
  )
    return messages[item.unmetRequirement] ?? messages.failed;
  if (item.stage === "complete") return messages[item.status ?? "submitted"] ?? messages.submitted;
  if (item.stage === "uploading" && item.humanCheck) {
    return item.humanCheck === "interactive"
      ? messages.humanCheckPrompt
      : messages.humanCheckWaiting;
  }
  return messages[item.stage];
};

/** How a finished file turned out, for styling: `accepted`, `restricted` or `rejected`. */
export const getUploadItemOutcome = (
  item: UploadItem,
): "accepted" | "restricted" | "rejected" | undefined => {
  if (item.stage === "failed") return "rejected";
  if (item.stage !== "complete") return undefined;
  if (item.refusal !== undefined || item.unmetRequirement) return "rejected";
  if (item.status === "blocked" || item.status === "purged") return "rejected";
  return item.status === "age-restricted" ? "restricted" : "accepted";
};

/**
 * A byte count for people, such as `1.2 MiB`: binary units, labelled as such, the unit of every
 * CalmLens size limit.
 */
export const formatBytes = (bytes: number, locale?: string): string => {
  const lang =
    locale ??
    (typeof document !== "undefined" ? document.documentElement?.lang || undefined : undefined);
  const format = (n: number, maxFractionDigits: number) =>
    new Intl.NumberFormat(lang, { maximumFractionDigits: maxFractionDigits }).format(n);
  if (bytes < 1024) return `${format(bytes, 0)} B`;
  const units = ["KiB", "MiB", "GiB", "TiB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value >= 10 ? format(Math.round(value), 0) : format(value, 1)} ${units[unit]}`;
};

/** Everything a file's row shows, worked out once for every framework's uploader. */
export interface UploadItemView {
  message: string;
  outcome?: "accepted" | "restricted" | "rejected";
  busy: boolean;
  /** Sent bytes from 0 to 100, or `undefined` for an indeterminate bar while checking. */
  progressPercent?: number;
  canRetry: boolean;
  /** The retry button's accessible name, including the file name. */
  retryLabel: string;
  /** The progress bar's accessible name, including the file name. */
  progressLabel: string;
  /**
   * The remove button's accessible name: cancel while the file is busy, when the button cancels
   * the upload and keeps its row to retry.
   */
  removeLabel: string;
  /** The file-type icon shown when there is no image preview, as SVG markup. */
  fileIcon: string;
  size: string;
}

export { isUploadItemBusy };

export const describeUploadItem = (
  item: UploadItem,
  messages: CalmLensMessages,
  icons?: WidgetIcons,
): UploadItemView => {
  const busy = isUploadItemBusy(item);
  const message = getUploadItemMessage(item, messages);
  return {
    message,
    outcome: getUploadItemOutcome(item),
    busy,
    progressPercent:
      item.stage === "uploading" && !item.humanCheck && item.progress !== null
        ? Math.round(item.progress * 100)
        : undefined,
    canRetry:
      (item.stage === "failed" &&
        !item.errorCode?.startsWith("file/") &&
        item.refusal === undefined) ||
      (item.stage === "complete" && item.status === "pending" && Boolean(item.canRetryCheck)),
    retryLabel: formatMessage(messages.retryFile || messages.retry, { name: item.file.name }),
    progressLabel: `${item.file.name}: ${message}`,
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
  notice?: string;
}

export const describeUploader = (
  snapshot: UploadSnapshot,
  options: Pick<
    UploadControllerOptions,
    "multiple" | "maxFileSizeInBytes" | "maxFileSize" | "byType"
  >,
  messages: CalmLensMessages,
): UploaderView => {
  const notice = snapshot.notice
    ? snapshot.notice.code === "file/too-many" && snapshot.notice.limit === 1
      ? messages["file/too-many-one"]
      : formatMessage(messages[snapshot.notice.code] ?? messages.failed, {
          limit: String(snapshot.notice.limit ?? ""),
        })
    : undefined;
  return {
    showDropzone: Boolean(options.multiple) || snapshot.items.length === 0,
    chooseLabel: options.multiple ? messages.chooseFiles : messages.chooseFile,
    // One size would be wrong for some files when types have their own, unless the app's own
    // hint says what they are.
    hint:
      options.byType && messages.maxFileSizeHint.includes("{size}")
        ? undefined
        : getDropzoneHint(messages, options.maxFileSizeInBytes ?? options.maxFileSize),
    notice,
  };
};
