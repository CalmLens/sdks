<script lang="ts">
  import {
    type ReviewsInitialPage,
    type ReviewsMessages,
    renderReviewsPreview,
    type WidgetIcons,
  } from "../ui/reviews/index.js";

  let {
    page,
    messages,
    icons,
    class: className,
    style: styleAttr,
    ...rest
  }: {
    page: ReviewsInitialPage;
    messages?: Partial<ReviewsMessages>;
    icons?: WidgetIcons;
    class?: string;
    style?: string;
    [attribute: string]: unknown;
  } = $props();
</script>

<div {...rest} data-cl-widget="reviews" class={className} style={styleAttr}>
  {@html renderReviewsPreview(page, messages, icons)}
</div>
