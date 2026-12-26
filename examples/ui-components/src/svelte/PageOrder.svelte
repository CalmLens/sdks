<script lang="ts">
  import { CalmLensPageStrip } from "calmlens/svelte";

  // `pages` holds the numbers of the pages to keep, in order. Save it with your own record.
  let { src, pages = $bindable() }: { src: string; pages: number[] } = $props();
</script>

<CalmLensPageStrip
  src={`${src}/rendered`}
  label="Pages"
  {pages}
  onPagesChange={(next: number[]) => (pages = next)}
/>
