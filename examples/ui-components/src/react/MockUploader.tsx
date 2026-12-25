import { CalmLensUploader, type UploadControllerOptions } from "calmlens/react";
import { MockCalmLensAppClient } from "calmlens/testing";

const createClient: NonNullable<UploadControllerOptions["createClient"]> = (options) =>
  new MockCalmLensAppClient({
    ...options,
    mockOptions: { moderate: () => "blocked", uploader: { maxSizeInBytes: 5_000_000 } },
  });

export function MockUploader() {
  return <CalmLensUploader uploaderId="test-uploader" createClient={createClient} />;
}
