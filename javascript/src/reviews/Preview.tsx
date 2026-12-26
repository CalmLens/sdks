import type { CSSProperties, HTMLAttributes } from "react";
import type { WidgetIcons } from "../ui/Icons";
import { reviewSheets } from "../ui/ReactStyleSheets";
import { WidgetStyles } from "../ui/ReactStyles";
import type { ReviewsMessages } from "../ui/reviews/Messages";
import {
  type ReviewsInitialPage,
  type ReviewsPreviewOptions,
  renderReviewsPreview,
} from "../ui/reviews/Preview";
import { serverTheme } from "../ui/ServerTheme";

export interface CalmLensReviewsPreviewProps
  extends Omit<HTMLAttributes<HTMLDivElement>, "children" | "dangerouslySetInnerHTML"> {
  /** Without one, it says it's loading. */
  page?: ReviewsInitialPage;
  messages?: Partial<ReviewsMessages>;
  icons?: WidgetIcons;
  /** The widget's other options, such as its heading level. */
  options?: ReviewsPreviewOptions;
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
  options,
  unstyled,
  styleNonce,
  className,
  style,
  ...attributes
}: CalmLensReviewsPreviewProps) {
  const { style: theme, ...scheme } = serverTheme(page?.thread.settings ?? {});
  return (
    <>
      <WidgetStyles sheets={reviewSheets} unstyled={unstyled} nonce={styleNonce} />
      <div
        {...scheme}
        {...attributes}
        className={className}
        style={theme ? { ...(theme as CSSProperties), ...style } : style}
        data-cl-widget="reviews"
        dangerouslySetInnerHTML={{ __html: renderReviewsPreview(page, messages, icons, options) }}
      />
    </>
  );
}
