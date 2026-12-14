import type { CSSProperties } from "react";
import type { CommentsMessages } from "../ui/comments";
import { commentSheets, renderStyleTags } from "../ui/ReactStyleSheets";
import { type CommentsInitialPage, renderCommentsPreview } from "../ui/ServerPreview";

export interface CalmLensCommentsPreviewProps {
  page: CommentsInitialPage;
  messages?: Partial<CommentsMessages>;
  unstyled?: boolean;
  nonce?: string;
  className?: string;
  style?: CSSProperties;
}

/** The public, read-only part of a thread. Server-safe: no client hooks or API access required. */
export function CalmLensCommentsPreview({
  page,
  messages,
  unstyled,
  nonce,
  className,
  style,
}: CalmLensCommentsPreviewProps) {
  return (
    <>
      {renderStyleTags(commentSheets, unstyled, nonce)}
      <div
        data-cl-widget="comments"
        className={className}
        style={style}
        dangerouslySetInnerHTML={{ __html: renderCommentsPreview(page, messages) }}
      />
    </>
  );
}
