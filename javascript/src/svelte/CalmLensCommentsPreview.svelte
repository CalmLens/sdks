<script lang="ts">
  // Public, read-only comment thread HTML preview; no browser runtime or API access required.
  import type { CommentsInitialPage, CommentsMessages } from "../ui/comments/index.js";
  import { renderCommentsPreview } from "../ui/comments/index.js";

  let {
    page,
    messages,
    class: className,
    style: styleAttr,
    ...rest
  }: {
    page: CommentsInitialPage;
    messages?: Partial<CommentsMessages>;
    class?: string;
    style?: string;
    [attribute: string]: unknown;
  } = $props();
</script>

<div {...rest} class={className} style={styleAttr} data-cl-widget="comments">
  {@html renderCommentsPreview(page, messages)}
</div>
