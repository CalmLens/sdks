<script lang="ts">
  import "calmlens/comments.css";
  import { es } from "calmlens/locales/es";
  import { CalmLensComments } from "calmlens/svelte";

  let { thread }: { thread: string } = $props();
</script>

<CalmLensComments projectId="proj_7Hq2Vn9Lx4Rt6Bp3Kw8M" {thread} locale={es} />
