export declare const COMMENTER_TOKEN_DEFAULT_TTL_SECONDS = 600;
export declare const COMMENTER_TOKEN_MAX_TTL_SECONDS = 3600;
interface CommenterTokenClaims {
  /** Format version. */
  v: 1;
  /** Project ID. */
  p: string;
  /** Prefix of the API key that signed the token, to find its hash. */
  k: string;
  /** Expiry, in milliseconds since the Unix epoch. */
  e: number;
  /** Your user's ID. */
  u: string;
  /** Display name. */
  n: string;
  /** Avatar image URL. */
  a?: string;
  /** Email address for reply emails. */
  m?: string;
}
/** What your server knows about its signed-in user. */
interface CommenterTokenUser {
  id: string;
  name: string;
  avatarUrl?: string;
  email?: string;
}
/** Signs a token for `user` on `projectId` with `apiKey`, lasting `expiresInSeconds`. */
export declare const signCommenterToken: (options: {
  apiKey: string;
  projectId: string;
  user: CommenterTokenUser;
  expiresInSeconds?: number;
  now?: number;
}) => Promise<string>;
/** Reads a token's claims without checking its signature; undefined when it isn't well formed. */
export declare const decodeCommenterToken: (token: string) => {
  claims: CommenterTokenClaims;
  body: string;
  signature: string;
} | undefined;
export {};