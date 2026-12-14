// packages/shared/src/AssetBatchOperations.ts
/** What an asset batch operation (`POST /projects/:projectId/assets/batch`) can do to each asset. */
const ASSET_BATCH_OPERATIONS = [
	"delete",
	"delete-permanently",
	"restore",
	"remove-content",
	"add-tags",
	"remove-tags",
	"move",
	"set-visibility",
	"update-metadata",
	"auto-tag"
];
export { ASSET_BATCH_OPERATIONS };
