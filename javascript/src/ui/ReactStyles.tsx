import { COMMENT_RULES } from "./comments/Styles";
import { COMPOSER_RULES } from "./composer/Styles";
import { MEDIA_STYLES, PICKER_STYLES } from "./MediaStyles";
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
export const pickerSheets = [base, { id: "picker", css: PICKER_STYLES }];
export const mediaSheets = [base, { id: "media", css: MEDIA_STYLES }];

/** React hoists each sheet once per page, including during server rendering. */
export function WidgetStyles({
  unstyled,
  sheets,
}: {
  unstyled?: boolean;
  sheets: readonly { id: string; css: string }[];
}) {
  return unstyled
    ? null
    : sheets.map(({ id, css }) => (
        <style
          key={id}
          href={`calmlens-styles-${id}`}
          precedence={id === "base" ? "calmlens-base" : "calmlens"}
        >
          {css}
        </style>
      ));
}
