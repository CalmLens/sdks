import "./Permissions-CqSWIOiF.js";
/** What an asset batch operation (`POST /projects/:projectId/assets/batch`) can do to each asset. */
export declare const ASSET_BATCH_OPERATIONS: readonly ["delete", "delete-permanently", "restore", "remove-content", "add-tags", "remove-tags", "move", "update-metadata", "auto-tag"];
type AssetBatchOperation = (typeof ASSET_BATCH_OPERATIONS)[number];
export type { AssetBatchOperation };