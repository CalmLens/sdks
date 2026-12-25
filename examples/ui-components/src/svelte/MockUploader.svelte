<script lang="ts">
  import "calmlens/styles.css";
  import { CalmLensUploader, type UploadControllerOptions } from "calmlens/svelte";
  import { MockCalmLensAppClient } from "calmlens/testing";

  const createClient: NonNullable<UploadControllerOptions["createClient"]> = (options) =>
    new MockCalmLensAppClient({
      ...options,
      mockOptions: { moderate: () => "blocked", uploader: { maxSizeInBytes: 5_000_000 } },
    });
</script>

<CalmLensUploader uploaderId="test-uploader" {createClient} />
