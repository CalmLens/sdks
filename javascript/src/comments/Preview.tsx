import type { CSSProperties } from "react";
import type { CommentsMessages } from "../ui/comments";
import { commentSheets, renderStyleTags } from "../ui/ReactStyleSheets";
import {
  type CommentsInitialPage,
  type CommentsPreviewOptions,
  renderCommentsPreview,
} from "../ui/ServerPreview";
import { serverTheme } from "../ui/ServerTheme";

export interface CalmLensCommentsPreviewProps {
  /** Without one, it says it's loading. */
  page?: CommentsInitialPage;
  messages?: Partial<CommentsMessages>;
  /** The widget's other options, such as its icons and heading level. */
  options?: CommentsPreviewOptions;
  unstyled?: boolean;
  nonce?: string;
  className?: string;
  style?: CSSProperties;
}

/** The public, read-only part of a thread. Server-safe: no client hooks or API access required. */
export function CalmLensCommentsPreview({
  page,
  messages,
  options,
  unstyled,
  nonce,
  className,
  style,
}: CalmLensCommentsPreviewProps) {
  const { style: theme, ...scheme } = serverTheme(page?.thread.settings ?? {});
  return (
    <>
      {renderStyleTags(commentSheets, unstyled, nonce)}
      <div
        data-cl-widget="comments"
        {...scheme}
        className={className}
        style={theme ? { ...(theme as CSSProperties), ...style } : style}
        // How long ago each was posted can change on the way here
        suppressHydrationWarning
        dangerouslySetInnerHTML={{ __html: renderCommentsPreview(page, messages, options) }}
      />
    </>
  );
}
