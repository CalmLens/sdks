<script lang="ts">
  // Public, read-only comment thread HTML preview; no browser runtime or API access required.
  import type {
    CommentsInitialPage,
    CommentsMessages,
    CommentsPreviewOptions,
  } from "../ui/comments/index.js";
  import { renderCommentsPreview } from "../ui/comments/index.js";
  import { serverTheme, styleText } from "../ui/ServerTheme.js";

  let {
    page,
    messages,
    options,
    class: className,
    style: styleAttr,
    ...rest
  }: {
    /** Without one, it says it's loading. */
    page?: CommentsInitialPage;
    messages?: Partial<CommentsMessages>;
    /** The widget's other options, such as its icons and heading level. */
    options?: CommentsPreviewOptions;
    class?: string;
    style?: string;
    [attribute: string]: unknown;
  } = $props();

  const theme = $derived(serverTheme(page?.thread.settings ?? {}));
  const style = $derived([styleText(theme.style), styleAttr].filter(Boolean).join(";") || undefined);
</script>

<div {...rest} class={className} {style} data-cl-scheme={theme["data-cl-scheme"]} data-cl-widget="comments">
  {@html renderCommentsPreview(page, messages, options)}
</div>
