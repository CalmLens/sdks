/** The prefix of a grant's token, the URL segment that takes the asset's place. */
export declare const ASSET_GRANT_TOKEN_PREFIX = "sig_";
export declare const SIGNED_ASSET_URL_MAX_TTL_SECONDS = 86400;
/** Bytes of the HMAC-SHA256 a grant keeps: 128 bits. */
export declare const ASSET_GRANT_MAC_BYTES = 16;
/**
 * What a grant serves: `all`, every resource but the exact uploaded file; `original`, that file
 * too; a lens's identifier (`{ lens }`), only that lens's `rendered` and `preview` images; or a
 * transform-locked grant (`{ transform }`), only that exact resource and signed transform selector.
 */
type AssetGrantScope = "all" | "original" | {
  lens: string;
} | {
  transform: string;
};
/** What a key-signed grant grants: one asset of one project until it expires. */
interface ApiKeyAssetGrantClaims {
  projectId: string;
  /** The asset, by ID or by the external ID it was uploaded with. */
  asset: {
    assetId: string;
  } | {
    externalId: string;
  };
  scope: AssetGrantScope;
  /** Milliseconds since the Unix epoch; the grant carries it rounded up to the second. */
  expiresAt: number;
}
/** The signing secret: the SHA-256 of the API key, which CalmLens stores instead of the key. */
export declare const apiKeySigningSecret: (apiKey: string) => Promise<string>;
/**
 * The ID a grant names its key by: a hash of the key's signing secret, so it identifies the key
 * without revealing any of it.
 */
export declare const assetGrantKeyId: (keyHash: string) => Promise<string>;
/** A key-signed payload's parts, or undefined when it is not one. */
export declare const decodeApiKeyAssetGrantPayload: (payload: string) => {
  keyId: string;
  expiresAt: number;
  scope: AssetGrantScope;
  asset: {
    assetId: string;
  } | {
    externalId: string;
  };
} | undefined;
/** The grant's MAC: HMAC-SHA256 under the key's signing secret, keyed to the project. */
export declare const apiKeyAssetGrantMac: (keyHash: string, projectId: string, payload: string) => Promise<Uint8Array>;
/**
 * Signs a grant with `apiKey` and returns its token, `sig_` and the payload and MAC,
 * base64url-encoded. The signed asset URL is the CDN's `/assets/<projectId>/<token>`, with each
 * resource a path beneath it.
 */
export declare const signAssetGrant: (claims: ApiKeyAssetGrantClaims, apiKey: string) => Promise<string>;
/** The query parameter a transform signature travels in: `?s=<signature>`. */
export declare const TRANSFORM_SIGNATURE_PARAM = "s";
/**
 * Raw input to signing, each part as written in the URL: the project,
 * the asset segment (`asset_…`, `ext:…` or a `sig_…` grant), the resource (`rendered`, `preview`
 * or `clip`) and the selector after it, such as `@card,width=640`.
 */
interface TransformSignatureTarget {
  projectId: string;
  assetSegment: string;
  resource: string;
  selector: string;
}
export declare const signedTransformSelector: (selector: string) => string;
/** Hash of `(resource, signedTransformSelector(selector))`, 16 base64url characters, for `t:` grants. */
export declare const assetGrantTransformHash: (resource: string, selector: string) => Promise<string>;
/** Signs a transform with `apiKey`: the key's grant ID, then the MAC, 28 characters in all. */
export declare const signTransform: (target: TransformSignatureTarget, apiKey: string) => Promise<string>;
export {};