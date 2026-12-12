import { n as sha256Hex, t as hmacSha256Hex } from "./CryptoUtils-BLCa-oZe.js";
import { a as uploadTokenKeyPrefix } from "./UploadToken-D6io77gl.js";
// packages/shared/src/CommenterToken.ts
const COMMENTER_TOKEN_PREFIX = "clct_";
const COMMENTER_TOKEN_DEFAULT_TTL_SECONDS = 600;
const COMMENTER_TOKEN_MAX_TTL_SECONDS = 3600;
const SIGNING_CONTEXT = "calmlens-commenter-token:v1:";
const toBase64Url = (value) => btoa(String.fromCharCode(...new TextEncoder().encode(value))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const fromBase64Url = (value) => {
	const binary = atob(value.replaceAll("-", "+").replaceAll("_", "/"));
	return new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
};
/** Signs a token for `user` on `projectId` with `apiKey`, lasting `expiresInSeconds`. */
const signCommenterToken = async (options) => {
	const ttl = Math.min(options.expiresInSeconds ?? 600, COMMENTER_TOKEN_MAX_TTL_SECONDS);
	const claims = {
		v: 1,
		p: options.projectId,
		k: uploadTokenKeyPrefix(options.apiKey),
		e: (options.now ?? Date.now()) + ttl * 1e3,
		u: options.user.id,
		n: options.user.name,
		...options.user.avatarUrl ? { a: options.user.avatarUrl } : {},
		...options.user.email ? { m: options.user.email } : {}
	};
	const body = toBase64Url(JSON.stringify(claims));
	const signature = await hmacSha256Hex(await sha256Hex(options.apiKey), SIGNING_CONTEXT + body);
	return `${COMMENTER_TOKEN_PREFIX}${body}.${signature}`;
};
/** Reads a token's claims without checking its signature; undefined when it isn't well formed. */
const decodeCommenterToken = (token) => {
	if (!token.startsWith("clct_")) return void 0;
	const [body, signature, extra] = token.slice(5).split(".");
	if (!body || !signature || extra !== void 0 || !/^[0-9a-f]{64}$/.test(signature)) return void 0;
	try {
		const claims = JSON.parse(fromBase64Url(body));
		if (claims.v !== 1 || typeof claims.p !== "string" || typeof claims.k !== "string" || typeof claims.e !== "number" || typeof claims.u !== "string" || !claims.u || claims.u.length > 256 || typeof claims.n !== "string" || claims.a !== void 0 && typeof claims.a !== "string" || claims.m !== void 0 && typeof claims.m !== "string") return void 0;
		return {
			claims,
			body,
			signature
		};
	} catch {
		return;
	}
};
export { COMMENTER_TOKEN_DEFAULT_TTL_SECONDS, COMMENTER_TOKEN_MAX_TTL_SECONDS, decodeCommenterToken, signCommenterToken };
