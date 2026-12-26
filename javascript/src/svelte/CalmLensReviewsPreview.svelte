<script lang="ts">
  import {
    type ReviewsInitialPage,
    type ReviewsMessages,
    type ReviewsPreviewOptions,
    renderReviewsPreview,
    type WidgetIcons,
  } from "../ui/reviews/index.js";
  import { serverTheme, styleText } from "../ui/ServerTheme.js";

  let {
    page,
    messages,
    icons,
    options,
    class: className,
    style: styleAttr,
    ...rest
  }: {
    /** Without one, it says it's loading. */
    page?: ReviewsInitialPage;
    messages?: Partial<ReviewsMessages>;
    icons?: WidgetIcons;
    /** The widget's other options, such as its heading level. */
    options?: ReviewsPreviewOptions;
    class?: string;
    style?: string;
    [attribute: string]: unknown;
  } = $props();

  const theme = $derived(serverTheme(page?.thread.settings ?? {}));
  const style = $derived([styleText(theme.style), styleAttr].filter(Boolean).join(";") || undefined);
</script>

<div {...rest} data-cl-widget="reviews" class={className} {style} data-cl-scheme={theme["data-cl-scheme"]}>
  {@html renderReviewsPreview(page, messages, icons, options)}
</div>
