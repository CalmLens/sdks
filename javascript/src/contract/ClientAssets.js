// packages/shared/src/ClientAssets.ts
/** Coarse asset kind for client grids and pickers. */
const clientAssetKind = (type) => type === "image" || type === "video" || type === "audio" ? type : type === "plaintext-document" || type === "multimedia-document" ? "document" : "file";
export { clientAssetKind };
