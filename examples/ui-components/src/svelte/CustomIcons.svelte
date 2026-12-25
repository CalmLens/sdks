<script lang="ts">
  import "calmlens/styles.css";
  import { CalmLensComments, CalmLensUploader, type WidgetIcons } from "calmlens/svelte";

  let {
    projectId,
    articleId,
    uploaderId,
  }: { projectId: string; articleId: string; uploaderId: string } = $props();

  const icons = {
    attach: "M12 4v16M4 12h16",
    remove: "M7 7l10 10M17 7L7 17",
  } satisfies WidgetIcons;
</script>

<CalmLensComments {projectId} thread={articleId} {icons} />
<CalmLensUploader {uploaderId} {icons} />
