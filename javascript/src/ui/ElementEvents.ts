import type { AssetAvailability } from "../client/CalmLensTypes";
import type { CalmLensUpload, UploadItem, UploadSnapshot } from "./BrowserUpload";

/** The `detail` of each event the elements dispatch. */
export interface CalmLensElementEvents {
  "calmlens-uploaded": CalmLensUpload;
  "calmlens-rejected": UploadItem;
  "calmlens-failed": UploadItem;
  "calmlens-removed": UploadItem;
  "calmlens-change": UploadSnapshot;
  "calmlens-load": undefined;
  "calmlens-error": undefined;
  "calmlens-availability-change": AssetAvailability;
  "calmlens-age-confirm-request": undefined;
  "calmlens-play": undefined;
  "calmlens-ended": undefined;
  "calmlens-timeupdate": number;
}
