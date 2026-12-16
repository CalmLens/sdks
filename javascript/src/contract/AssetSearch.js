// packages/shared/src/AssetSearch.ts
const encodeBase64Url = (value) => {
	const bytes = new TextEncoder().encode(value);
	let binary = "";
	for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
	return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/u, "");
};
const decodeBase64Url = (token) => {
	try {
		const padded = token.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((token.length + 3) % 4);
		const binary = atob(padded);
		const bytes = new Uint8Array(binary.length);
		for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
		return new TextDecoder().decode(bytes);
	} catch {
		return null;
	}
};
const encodeAssetSearchCursor = (cursor) => encodeBase64Url(JSON.stringify([
	cursor.offset,
	cursor.query,
	cursor.mode,
	cursor.uploaderId ?? null,
	cursor.folderId ?? null,
	cursor.accept ?? null,
	...cursor.decision !== void 0 ? [cursor.decision] : []
]));
const decodeAssetSearchCursor = (token, expected) => {
	const decoded = decodeBase64Url(token);
	if (!decoded) return null;
	let parsed;
	try {
		parsed = JSON.parse(decoded);
	} catch {
		return null;
	}
	if (!Array.isArray(parsed) || parsed.length !== 6 && parsed.length !== 7) return null;
	const [offset, query, mode, uploaderId, folderId, accept, decision] = parsed;
	if (typeof offset !== "number" || !Number.isInteger(offset) || offset < 1 || query !== expected.query || mode !== expected.mode || (uploaderId ?? void 0) !== expected.uploaderId || (folderId ?? void 0) !== expected.folderId || (accept ?? void 0) !== expected.accept || (decision ?? void 0) !== expected.decision) return null;
	return offset;
};
export { decodeAssetSearchCursor, encodeAssetSearchCursor };
