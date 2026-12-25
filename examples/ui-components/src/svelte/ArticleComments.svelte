<script lang="ts">
  import "calmlens/comments.css";
  import { CalmLensComments } from "calmlens/svelte";

  let {
    article,
    onCountChange,
  }: { article: { id: string; url: string; title: string }; onCountChange?: (count: number) => void } =
    $props();
</script>

<CalmLensComments
  projectId="proj_7Hq2Vn9Lx4Rt6Bp3Kw8M"
  thread={article.id}
  url={article.url}
  title={article.title}
  {onCountChange}
/>
