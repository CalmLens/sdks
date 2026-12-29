<script lang="ts">
  import "calmlens/comments.css";
  import { CalmLensComments } from "calmlens/svelte";

  let { thread }: { thread: string } = $props();

  const mentions = {
    search: async (query: string) =>
      (await fetch(`/api/people?q=${encodeURIComponent(query)}`)).json(),
    getUrl: (handle: string) => `/people/${handle}`,
  };
</script>

<CalmLensComments projectId="proj_7Hq2Vn9Lx4Rt6Bp3Kw8M" {thread} {mentions} />
