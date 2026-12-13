import { n as sha256Hex, t as hmacSha256Hex } from "./CryptoUtils-BLCa-oZe.js";
import { a as uploadTokenKeyPrefix } from "./UploadToken-D6io77gl.js";
// packages/shared/src/AuthorToken.ts
const AUTHOR_TOKEN_PREFIX = "clat_";
const AUTHOR_TOKEN_DEFAULT_TTL_SECONDS = 600;
const AUTHOR_TOKEN_MAX_TTL_SECONDS = 3600;
const SIGNING_CONTEXT = "calmlens-author-token:v1:";
const toBase64Url = (value) => btoa(String.fromCharCode(...new TextEncoder().encode(value))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const fromBase64Url = (value) => {
	const binary = atob(value.replaceAll("-", "+").replaceAll("_", "/"));
	return new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
};
/** Signs a token for `user` on `projectId` with `apiKey`, lasting `expiresInSeconds`. */
const signAuthorToken = async (options) => {
	const ttl = Math.min(options.expiresInSeconds ?? 600, AUTHOR_TOKEN_MAX_TTL_SECONDS);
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
	return `${AUTHOR_TOKEN_PREFIX}${body}.${signature}`;
};
/** Reads a token's claims without checking its signature; undefined when it isn't well formed. */
const decodeAuthorToken = (token) => {
	if (!token.startsWith("clat_")) return void 0;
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
export { AUTHOR_TOKEN_DEFAULT_TTL_SECONDS, AUTHOR_TOKEN_MAX_TTL_SECONDS, decodeAuthorToken, signAuthorToken };
