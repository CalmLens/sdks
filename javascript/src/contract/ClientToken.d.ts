export declare const CLIENT_TOKEN_DEFAULT_TTL_SECONDS = 600;
export declare const CLIENT_TOKEN_MAX_TTL_SECONDS = 3600;
/** Scoped read/browse capability on folders and assets. */
interface ClientTokenReadClaims {
  /** Root folder ID; omits project root access outside this folder subtree. */
  f?: string;
  /** Comma-separated MIME types or patterns (`image/*`, `video/mp4`). */
  t?: string;
  /** Set when the holder may also list files that aren't available to everyone, with their status. */
  s?: true;
}
/** Upload capability through one configured uploader. */
interface ClientTokenUploadClaims {
  /** Uploader ID (`upl_…`). */
  u: string;
  /** Random ID making the token single-use (`singleUse !== false`). */
  n?: string;
  /** External ID applied to the uploaded asset. */
  x?: string;
  /** Open bundle ID the upload joins as a sub-asset. */
  p?: string;
  /** Name of the uploaded asset, whatever name the upload gives. */
  l?: string;
  /** Visibility of the uploaded asset, instead of its uploader's. */
  v?: "public" | "private";
  /** Processing options that override its uploader's. */
  o?: Record<string, unknown>;
  /** Largest upload it allows, in bytes; its uploader's limit applies too. */
  s?: number;
  /** Comma-separated file types it allows; its uploader's apply too. */
  c?: string;
  /** Metadata applied to the uploaded asset, by field ID. */
  m?: Record<string, unknown>;
  /** Tags applied to the uploaded asset. */
  g?: string[];
  /**
   * Comma-separated MIME types or patterns the upload may have as well as its uploader's. Honoured
   * only in tokens CalmLens signs itself: a private thread's attachments may be audio.
   */
  t?: string;
  /** Moderation policy ID (`pol_…`) overriding the uploader's and project's policy. */
  y?: string;
}
/** Signed-in end-user identity, shared across uploads and Discussions SSO. */
interface ClientTokenAuthorClaims {
  /** Your user's ID (used directly as CalmLens `authorId`). */
  u: string;
  /** Display name (required to sign in to Discussions). */
  n?: string;
  /** Avatar image URL. */
  a?: string;
  /** Email address for reply notifications. */
  m?: string;
  /** Whether the author is verified (all threads when `true`, or specific thread keys). */
  v?: boolean | string[];
  /** Whether your server confirmed the author is an adult. */
  g?: boolean;
}
/** One discussion thread, opened to a page whose origin the project doesn't list. */
interface ClientTokenThreadClaims {
  /** Thread key. */
  k: string;
  /** Thread namespace, when it isn't the default one. */
  n?: string;
  /** Origin of the page the thread is on, such as `https://example.com`. */
  o: string;
}
/** Claims encoded in a `clct_…` client token. */
interface ClientTokenClaims {
  /** Format version. */
  v: 1;
  /** Project ID. */
  p: string;
  /** Prefix of the signing API key, or `AUTHOR_CLIENT_TOKEN_SIGNER`. */
  k: string;
  /** Expiry, in milliseconds since the Unix epoch. */
  e: number;
  /** Read/browse grant. */
  r?: ClientTokenReadClaims;
  /** Upload grant. */
  u?: ClientTokenUploadClaims;
  /** Author identity grant. */
  a?: ClientTokenAuthorClaims;
  /** Thread grant: the token is a page pass. */
  t?: ClientTokenThreadClaims;
  /** Set when the holder may rename and describe the files its read grant lists. */
  w?: true;
  /** Set when the holder may delete the files its read grant lists. */
  d?: true;
  /** Set when the holder skips the project's human check, for automated tests. */
  h?: true;
}
/**
 * The file types of an `accept` list, lower-cased (`image`, `video/mp4`, `.pdf`, comma-separated).
 * Returns undefined when empty or when any entry is not a file type.
 */
export declare const parseClientTokenAccept: (accept: string) => string[] | undefined;
/** Whether `mimeType` matches one of `types`. */
export declare const clientTokenAcceptsType: (types: readonly string[], mimeType: string) => boolean;
/**
 * The part of an API key a token names so the backend can find the key's hash. Matches the stored
 * `keyPrefix`: the fixed `clsk_<region>_` part plus four random characters.
 */
export declare const clientTokenKeyPrefix: (apiKey: string) => string;
/** Signs `claims` with raw `apiKey` and returns the token. */
export declare const signClientToken: (claims: ClientTokenClaims, apiKey: string) => Promise<string>;
/**
 * Reads a client token's claims without checking its signature; returns undefined when malformed.
 * Verify it with `verifyClientTokenSignature` before trusting the claims.
 */
export declare const decodeClientToken: (token: string) => {
  claims: ClientTokenClaims;
  body: string;
  signature: string;
} | undefined;
/** Whether `signature` signs `body` with the secret whose hex digest is `secretHex`. */
export declare const verifyClientTokenSignature: (body: string, signature: string, secretHex: string) => Promise<boolean>;
export type { ClientTokenClaims };