import { CHAT_RULES } from "./chat/Styles";
import { COMMENT_RULES } from "./comments/Styles";
import { COMPOSER_RULES } from "./composer/Styles";
import { CROP_RULES } from "./cropper/Styles";
import { FILMSTRIP_RULES } from "./filmstrip/Styles";
import { AUDIO_STYLES, mediaSheets } from "./MediaStyles";
import { PAGE_STRIP_RULES } from "./pages/Styles";
import { PHOTO_EDITOR_RULES } from "./photos/Styles";
import { PICKER_STYLES } from "./picker/Styles";
import { REVIEW_QUEUE_RULES } from "./queue/Styles";
import { renderStyleTags, type StyleSheetEntry } from "./ReactStyleTags";
import { REPORT_RULES } from "./report/Styles";
import { REVIEW_RULES } from "./reviews/Styles";
import { ASSET_STYLES, UPLOADER_STYLES } from "./Styles";
import { TIMELINE_RULES } from "./timeline/Styles";
import { VIEWER_RULES } from "./viewers/ViewerStyles";
import { WIDGET_STYLES } from "./WidgetStyles";
import { WAVEFORM_RULES } from "./waveform/Styles";

// Keep dependencies explicit so a bundler can drop the sheets for unused components.
const base = { id: "base", css: WIDGET_STYLES };
const viewer = { id: "viewer", css: VIEWER_RULES };
const composer = { id: "composer", css: COMPOSER_RULES };
const audio = { id: "audio", css: AUDIO_STYLES };
const waveform = { id: "waveform", css: WAVEFORM_RULES };
const timeline = { id: "timeline", css: TIMELINE_RULES };
export const waveformSheets = [base, timeline, waveform];
export const filmstripSheets = [base, timeline, { id: "filmstrip", css: FILMSTRIP_RULES }];
export const audioSheets = [base, audio, timeline, waveform];
export const viewerSheets = [base, viewer];
export const assetSheets = [
  base,
  { id: "asset", css: ASSET_STYLES },
  audio,
  timeline,
  waveform,
  viewer,
];
export const uploaderSheets = [base, { id: "uploader", css: UPLOADER_STYLES }];
export const composerSheets = [base, composer];
export const commentSheets = [base, composer, { id: "comments", css: COMMENT_RULES }];
export const reviewSheets = [base, composer, { id: "reviews", css: REVIEW_RULES }];
export const pickerSheets = [
  base,
  { id: "cropper", css: CROP_RULES },
  { id: "picker", css: PICKER_STYLES },
];
export const chatSheets = [base, composer, { id: "chat", css: CHAT_RULES }];
export const reportSheets = [base, { id: "report", css: REPORT_RULES }];
export const cropperSheets = [base, { id: "cropper", css: CROP_RULES }];
export const pageStripSheets = [base, { id: "pages", css: PAGE_STRIP_RULES }];
export const photoEditorSheets = [base, { id: "photos", css: PHOTO_EDITOR_RULES }];
export const reviewQueueSheets = [base, { id: "queue", css: REVIEW_QUEUE_RULES }];
export { mediaSheets, renderStyleTags, type StyleSheetEntry };
