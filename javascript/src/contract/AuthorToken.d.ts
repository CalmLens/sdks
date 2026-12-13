export declare const AUTHOR_TOKEN_DEFAULT_TTL_SECONDS = 600;
export declare const AUTHOR_TOKEN_MAX_TTL_SECONDS = 3600;
interface AuthorTokenClaims {
  /** Format version. */
  v: 1;
  /** Project ID. */
  p: string;
  /** Prefix of the API key that signed the token, to find its hash. */
  k: string;
  /** Expiry, in milliseconds since the Unix epoch. */
  e: number;
  /** Your user's ID (used directly as their CalmLens `authorId`). */
  u: string;
  /** Display name. */
  n: string;
  /** Avatar image URL. */
  a?: string;
  /** Email address for reply emails. */
  m?: string;
}
/** What your server knows about its signed-in user. */
interface AuthorTokenUser {
  id: string;
  name: string;
  avatarUrl?: string;
  email?: string;
}
/** Signs a token for `user` on `projectId` with `apiKey`, lasting `expiresInSeconds`. */
export declare const signAuthorToken: (options: {
  apiKey: string;
  projectId: string;
  user: AuthorTokenUser;
  expiresInSeconds?: number;
  now?: number;
}) => Promise<string>;
/** Reads a token's claims without checking its signature; undefined when it isn't well formed. */
export declare const decodeAuthorToken: (token: string) => {
  claims: AuthorTokenClaims;
  body: string;
  signature: string;
} | undefined;
export {};