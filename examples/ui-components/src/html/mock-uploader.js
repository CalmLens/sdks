import "calmlens/elements";
import { MockCalmLensAppClient } from "calmlens/testing";

export function mountMockUploader(container) {
  const uploader = document.createElement("calmlens-uploader");
  uploader.setAttribute("uploader-id", "test-uploader");
  uploader.createClient = (options) =>
    new MockCalmLensAppClient({
      ...options,
      mockOptions: { moderate: () => "blocked", uploader: { maxSizeInBytes: 5_000_000 } },
    });
  container.replaceChildren(uploader);
}
