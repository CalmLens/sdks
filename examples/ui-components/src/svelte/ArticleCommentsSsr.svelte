<script lang="ts">
  import "calmlens/comments.css";
  import { CalmLensComments, type CommentsInitialPage } from "calmlens/svelte";

  let {
    projectId,
    thread,
    initialPage,
  }: { projectId: string; thread: string; initialPage: CommentsInitialPage } = $props();
</script>

<CalmLensComments {projectId} {thread} sort="newest" {initialPage} />
