import type { CSSProperties, HTMLAttributes } from "react";
import type { WidgetIcons } from "../ui/Icons";
import { reviewSheets } from "../ui/ReactStyleSheets";
import { WidgetStyles } from "../ui/ReactStyles";
import type { ReviewsMessages } from "../ui/reviews/Messages";
import { type ReviewsInitialPage, renderReviewsPreview } from "../ui/reviews/Preview";

export interface CalmLensReviewsPreviewProps
  extends Omit<HTMLAttributes<HTMLDivElement>, "children" | "dangerouslySetInnerHTML"> {
  page: ReviewsInitialPage;
  messages?: Partial<ReviewsMessages>;
  icons?: WidgetIcons;
  unstyled?: boolean;
  styleNonce?: string;
  className?: string;
  style?: CSSProperties;
}

/** Static, read-only HTML preview of a product's rating summary and first page of reviews. */
export function CalmLensReviewsPreview({
  page,
  messages,
  icons,
  unstyled,
  styleNonce,
  className,
  style,
  ...attributes
}: CalmLensReviewsPreviewProps) {
  return (
    <>
      <WidgetStyles sheets={reviewSheets} unstyled={unstyled} nonce={styleNonce} />
      <div
        {...attributes}
        className={className}
        style={style}
        data-cl-widget="reviews"
        dangerouslySetInnerHTML={{ __html: renderReviewsPreview(page, messages, icons) }}
      />
    </>
  );
}
