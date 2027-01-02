import { i as isFileType, o as matchesFileType } from "./FileTypes-Pi7cqDAH.js";
import { n as sha256Hex, r as timingSafeEqual, t as hmacSha256Hex } from "./CryptoUtils-BLCa-oZe.js";
// packages/shared/src/ClientToken.ts
const CLIENT_TOKEN_PREFIX = "clct_";
const CLIENT_TOKEN_DEFAULT_TTL_SECONDS = 600;
const CLIENT_TOKEN_MAX_TTL_SECONDS = 3600;
/**
* The file types of an `accept` list, lower-cased (`image`, `video/mp4`, `.pdf`, comma-separated).
* Returns undefined when empty or when any entry is not a file type.
*/
const parseClientTokenAccept = (accept) => {
	if (accept.length > 500) return void 0;
	const types = [...new Set(accept.split(",").map((type) => type.trim().toLowerCase()).filter(Boolean))];
	if (!types.length || types.length > 20) return void 0;
	return types.every(isFileType) ? types : void 0;
};
/** Whether `mimeType` matches one of `types`. */
const clientTokenAcceptsType = (types, mimeType) => types.some((type) => matchesFileType(type, mimeType));
const SIGNING_CONTEXT = "calmlens-client-token:v1:";
const toBase64Url = (value) => btoa(String.fromCharCode(...new TextEncoder().encode(value))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const fromBase64Url = (value) => {
	const binary = atob(value.replaceAll("-", "+").replaceAll("_", "/"));
	return new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
};
/**
* The part of an API key a token names so the backend can find the key's hash. Matches the stored
* `keyPrefix`: the fixed `clsk_<region>_` part plus four random characters.
*/
const clientTokenKeyPrefix = (apiKey) => apiKey.substring(0, apiKey.startsWith("clsk_") ? 13 : 8);
/** Signs `claims` with `secretHex` (the SHA-256 hash of the signing key) and returns the token. */
const signClientTokenWithSecret = async (claims, secretHex) => {
	const body = toBase64Url(JSON.stringify(claims));
	const signature = await hmacSha256Hex(secretHex, SIGNING_CONTEXT + body);
	return `${CLIENT_TOKEN_PREFIX}${body}.${signature}`;
};
/** Signs `claims` with raw `apiKey` and returns the token. */
const signClientToken = async (claims, apiKey) => signClientTokenWithSecret(claims, await sha256Hex(apiKey));
const isPlainObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const isUploadMetadata = (value) => value === void 0 || isPlainObject(value) && Object.keys(value).length <= 100 && Object.keys(value).every((key) => key.trim() !== "") && new TextEncoder().encode(JSON.stringify(value)).length <= 8192;
const isUploadTags = (value) => value === void 0 || Array.isArray(value) && value.length <= 100 && value.every((tag) => typeof tag === "string" && tag.trim() !== "" && tag.length <= 256);
const isOptionalString = (value) => value === void 0 || typeof value === "string";
/**
* Reads a client token's claims without checking its signature; returns undefined when malformed.
* Verify it with `verifyClientTokenSignature` before trusting the claims.
*/
const decodeClientToken = (token) => {
	if (!token.startsWith("clct_")) return void 0;
	const [body, signature, extra] = token.slice(5).split(".");
	if (!body || !signature || extra !== void 0 || !/^[0-9a-f]{64}$/.test(signature)) return;
	try {
		const claims = JSON.parse(fromBase64Url(body));
		if (!isPlainObject(claims) || claims.v !== 1 || typeof claims.p !== "string" || !claims.p || typeof claims.k !== "string" || !claims.k || typeof claims.e !== "number" || !Number.isFinite(claims.e)) return;
		if (claims.r === void 0 && claims.u === void 0 && claims.a === void 0 && claims.t === void 0) return;
		if (claims.h !== void 0 && claims.h !== true) return void 0;
		for (const grant of [claims.w, claims.d]) if (grant !== void 0 && (grant !== true || claims.r === void 0)) return void 0;
		if (claims.r !== void 0) {
			if (!isPlainObject(claims.r) || !isOptionalString(claims.r.f) || claims.r.f !== void 0 && !claims.r.f || claims.r.t !== void 0 && (typeof claims.r.t !== "string" || !parseClientTokenAccept(claims.r.t)) || claims.r.s !== void 0 && claims.r.s !== true) return;
		}
		if (claims.u !== void 0) {
			if (!isPlainObject(claims.u) || typeof claims.u.u !== "string" || !claims.u.u || !isOptionalString(claims.u.n) || claims.u.n !== void 0 && !claims.u.n || !isOptionalString(claims.u.x) || !isOptionalString(claims.u.p) || !isUploadMetadata(claims.u.m) || !isUploadTags(claims.u.g) || !isOptionalString(claims.u.l) || claims.u.l !== void 0 && (!claims.u.l.trim() || claims.u.l.length > 1024) || claims.u.v !== void 0 && claims.u.v !== "public" && claims.u.v !== "private" || claims.u.o !== void 0 && !isPlainObject(claims.u.o) || claims.u.s !== void 0 && !(Number.isSafeInteger(claims.u.s) && claims.u.s > 0) || claims.u.c !== void 0 && (typeof claims.u.c !== "string" || !parseClientTokenAccept(claims.u.c)) || claims.u.t !== void 0 && (typeof claims.u.t !== "string" || !parseClientTokenAccept(claims.u.t)) || !isOptionalString(claims.u.y) || claims.u.y !== void 0 && (!claims.u.y || claims.u.y.length > 64)) return;
		}
		if (claims.a !== void 0) {
			if (!isPlainObject(claims.a) || typeof claims.a.u !== "string" || !claims.a.u || claims.a.u.length > 256 || !isOptionalString(claims.a.n) || !isOptionalString(claims.a.a) || !isOptionalString(claims.a.m) || claims.a.g !== void 0 && typeof claims.a.g !== "boolean" || claims.a.v !== void 0 && typeof claims.a.v !== "boolean" && (!Array.isArray(claims.a.v) || claims.a.v.length < 1 || claims.a.v.length > 50 || !claims.a.v.every((key) => typeof key === "string" && key.length >= 1 && key.length <= 256))) return;
		}
		if (claims.t !== void 0) {
			if (!isPlainObject(claims.t) || typeof claims.t.k !== "string" || !claims.t.k || claims.t.k.length > 256 || !isOptionalString(claims.t.n) || typeof claims.t.o !== "string" || !claims.t.o) return;
		}
		return {
			claims,
			body,
			signature
		};
	} catch {
		return;
	}
};
/** Whether `signature` signs `body` with the secret whose hex digest is `secretHex`. */
const verifyClientTokenSignature = async (body, signature, secretHex) => timingSafeEqual(await hmacSha256Hex(secretHex, SIGNING_CONTEXT + body), signature);
export { CLIENT_TOKEN_DEFAULT_TTL_SECONDS, CLIENT_TOKEN_MAX_TTL_SECONDS, clientTokenAcceptsType, clientTokenKeyPrefix, decodeClientToken, parseClientTokenAccept, signClientToken, verifyClientTokenSignature };
