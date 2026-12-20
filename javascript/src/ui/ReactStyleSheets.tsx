import { COMMENT_RULES } from "./comments/Styles";
import { COMPOSER_RULES } from "./composer/Styles";
import { mediaSheets } from "./MediaStyles";
import { PICKER_STYLES } from "./picker/Styles";
import { renderStyleTags, type StyleSheetEntry } from "./ReactStyleTags";
import { REVIEW_RULES } from "./reviews/Styles";
import { ASSET_STYLES, UPLOADER_STYLES } from "./Styles";
import { VIEWER_RULES } from "./viewers/ViewerStyles";
import { WIDGET_STYLES } from "./WidgetStyles";

// Keep dependencies explicit so a bundler can drop the sheets for unused components.
const base = { id: "base", css: WIDGET_STYLES };
const viewer = { id: "viewer", css: VIEWER_RULES };
const composer = { id: "composer", css: COMPOSER_RULES };
export const viewerSheets = [base, viewer];
export const assetSheets = [base, { id: "asset", css: ASSET_STYLES }, viewer];
export const uploaderSheets = [base, { id: "uploader", css: UPLOADER_STYLES }];
export const composerSheets = [base, composer];
export const commentSheets = [base, composer, { id: "comments", css: COMMENT_RULES }];
export const reviewSheets = [base, composer, { id: "reviews", css: REVIEW_RULES }];
export const pickerSheets = [base, { id: "picker", css: PICKER_STYLES }];
export { mediaSheets, renderStyleTags, type StyleSheetEntry };
