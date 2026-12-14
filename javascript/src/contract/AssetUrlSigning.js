import { n as sha256Hex, t as hmacSha256Hex } from "./CryptoUtils-BLCa-oZe.js";
// packages/shared/src/AssetUrlSigning.ts
/** The prefix of a grant's token, the URL segment that takes the asset's place. */
const ASSET_GRANT_TOKEN_PREFIX = "sig_";
const SIGNED_ASSET_URL_MAX_TTL_SECONDS = 86400;
/** Bytes of the HMAC-SHA256 a grant keeps: 128 bits. */
const ASSET_GRANT_MAC_BYTES = 16;
const KEY_ID_CONTEXT = "calmlens-asset-grant-key-id:v1:";
const MAC_CONTEXT = "calmlens-asset-grant-key:v1";
/** Bytes of the key ID: 72 bits, 12 base64url characters. */
const KEY_ID_BYTES = 9;
const hexToBytes = (hex) => Uint8Array.from(hex.match(/../g) ?? [], (byte) => Number.parseInt(byte, 16));
const base64UrlEncodeBytes = (bytes) => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
/** The signing secret: the SHA-256 of the API key, which CalmLens stores instead of the key. */
const apiKeySigningSecret = (apiKey) => sha256Hex(apiKey);
/**
* The ID a grant names its key by: a hash of the key's signing secret, so it identifies the key
* without revealing any of it.
*/
const assetGrantKeyId = async (keyHash) => base64UrlEncodeBytes(hexToBytes(await sha256Hex(KEY_ID_CONTEXT + keyHash)).subarray(0, KEY_ID_BYTES));
/** A lens identifier, as a lens-bound grant names it: as the lens API allows it. */
const LENS_IDENTIFIER = /^[a-z0-9-]{1,50}$/;
const ASSET_GRANT_TRANSFORM_CONTEXT = "calmlens-asset-grant-transform:v1";
const TRANSFORM_SCOPE_FIELD = /^t:([0-9A-Za-z_-]{16})$/;
/** A scope as a grant's payload carries it: nothing for `all`, `o`, `@<lens>`, or `t:<hash>`. */
const encodeAssetGrantScope = (scope) => {
	if (scope === "all") return "";
	if (scope === "original") return "o";
	if ("lens" in scope) return `@${scope.lens}`;
	return `t:${scope.transform}`;
};
/** A scope from its payload field, or undefined when it is not one. */
const decodeAssetGrantScope = (field) => {
	if (field === "") return "all";
	if (field === "o") return "original";
	if (field.startsWith("@")) {
		const lens = field.slice(1);
		return LENS_IDENTIFIER.test(lens) ? { lens } : void 0;
	}
	const transformMatch = TRANSFORM_SCOPE_FIELD.exec(field);
	return transformMatch ? { transform: transformMatch[1] } : void 0;
};
/**
* The payload a key-signed grant carries in the clear:
* `k1.<key ID>.<expiry in seconds, base 36>.<scope>.<asset>`, where the scope is nothing for every
* resource but the original, `o` for the original too, or `@<lens>` for only that lens's images,
* and the asset is its ID or `ext:` and its external ID (last, so it may hold dots). The project is
* in the URL beside it, so it is signed but not carried.
*/
const encodeApiKeyAssetGrantPayload = (keyId, claims) => [
	"k1",
	keyId,
	Math.ceil(claims.expiresAt / 1e3).toString(36),
	encodeAssetGrantScope(claims.scope),
	"assetId" in claims.asset ? claims.asset.assetId : `ext:${claims.asset.externalId}`
].join(".");
/** A key-signed payload's parts, or undefined when it is not one. */
const decodeApiKeyAssetGrantPayload = (payload) => {
	const [version, keyId, expiry, scopeField, ...rest] = payload.split(".");
	const asset = rest.join(".");
	if (version !== "k1" || !keyId || !expiry || scopeField === void 0) return void 0;
	if (!/^[0-9A-Za-z_-]+$/.test(keyId) || !/^[0-9a-z]+$/.test(expiry)) return void 0;
	const scope = decodeAssetGrantScope(scopeField);
	if (!scope) return void 0;
	const reference = asset.startsWith("ext:") ? asset.length > 4 ? { externalId: asset.slice(4) } : void 0 : /^asset_[0-9A-Za-z]+$/.test(asset) ? { assetId: asset } : void 0;
	if (!reference) return void 0;
	return {
		keyId,
		expiresAt: Number.parseInt(expiry, 36) * 1e3,
		scope,
		asset: reference
	};
};
/** The grant's MAC: HMAC-SHA256 under the key's signing secret, keyed to the project. */
const apiKeyAssetGrantMac = async (keyHash, projectId, payload) => hexToBytes(await hmacSha256Hex(keyHash, `${MAC_CONTEXT}\n${projectId}\n${payload}`)).subarray(0, 16);
/**
* Signs a grant with `apiKey` and returns its token, `sig_` and the payload and MAC,
* base64url-encoded. The signed asset URL is the CDN's `/assets/<projectId>/<token>`, with each
* resource a path beneath it.
*/
const signAssetGrant = async (claims, apiKey) => {
	const keyHash = await apiKeySigningSecret(apiKey);
	const payload = encodeApiKeyAssetGrantPayload(await assetGrantKeyId(keyHash), claims);
	const payloadBytes = new TextEncoder().encode(payload);
	const mac = await apiKeyAssetGrantMac(keyHash, claims.projectId, payload);
	const signed = new Uint8Array(payloadBytes.length + mac.length);
	signed.set(payloadBytes);
	signed.set(mac, payloadBytes.length);
	return `${ASSET_GRANT_TOKEN_PREFIX}${base64UrlEncodeBytes(signed)}`;
};
/** The query parameter a transform signature travels in: `?s=<signature>`. */
const TRANSFORM_SIGNATURE_PARAM = "s";
const TRANSFORM_MAC_CONTEXT = "calmlens-transform:v1";
const signedTransformSelector = (selector) => selector.split(",").filter((entry) => !entry.startsWith("format=") && entry !== "dpr=1" && entry !== "dpr=2" && entry !== "dpr=3").join(",");
/** Hash of `(resource, signedTransformSelector(selector))`, 16 base64url characters, for `t:` grants. */
const assetGrantTransformHash = async (resource, selector) => base64UrlEncodeBytes(hexToBytes(await sha256Hex(`${ASSET_GRANT_TRANSFORM_CONTEXT}\n${resource}\n${signedTransformSelector(selector)}`)).subarray(0, 12));
/** The signature's MAC: HMAC-SHA256 under the key's signing secret over the target's parts. */
const transformSignatureMac = async (keyHash, target) => base64UrlEncodeBytes(hexToBytes(await hmacSha256Hex(keyHash, [
	TRANSFORM_MAC_CONTEXT,
	target.projectId,
	target.assetSegment,
	target.resource,
	signedTransformSelector(target.selector)
].join("\n"))).subarray(0, 12));
/** Signs a transform with `apiKey`: the key's grant ID, then the MAC, 28 characters in all. */
const signTransform = async (target, apiKey) => {
	const keyHash = await apiKeySigningSecret(apiKey);
	return `${await assetGrantKeyId(keyHash)}${await transformSignatureMac(keyHash, target)}`;
};
export { ASSET_GRANT_MAC_BYTES, ASSET_GRANT_TOKEN_PREFIX, SIGNED_ASSET_URL_MAX_TTL_SECONDS, TRANSFORM_SIGNATURE_PARAM, apiKeyAssetGrantMac, apiKeySigningSecret, assetGrantKeyId, assetGrantTransformHash, decodeApiKeyAssetGrantPayload, signAssetGrant, signTransform, signedTransformSelector };
