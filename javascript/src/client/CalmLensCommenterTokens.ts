import {
  COMMENTER_TOKEN_DEFAULT_TTL_SECONDS,
  COMMENTER_TOKEN_MAX_TTL_SECONDS,
  signCommenterToken,
} from "../contract/CommenterToken.js";
import { invalidArgument } from "./CalmLensError";
import type { SignCommenterTokenOptions, SignedCommenterToken } from "./CalmLensTypes";

const optionalText = (value: unknown, name: string): string | undefined => {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") throw invalidArgument(`${name} must be a string`);
  return value;
};

/**
 * Signs a commenter token with `apiKey`, locally, for CalmLens Comments to sign your user in.
 * `CalmLensServerClient` and `MockCalmLensServerClient` share it so both check options the same
 * way. `calmlens/testing` exports it as `signCommenterToken`, whose fixed `now` (milliseconds since
 * the epoch) gives the same token every time, for comparing with known tokens in tests. A lifetime
 * over an hour signs for an hour, as CalmLens does.
 */
export const signCommenterTokenWithApiKey = async (
  apiKey: string,
  options: SignCommenterTokenOptions,
  { now = Date.now() }: { now?: number } = {},
): Promise<SignedCommenterToken> => {
  if (!options || typeof options !== "object") throw invalidArgument("Options are required");
  const { siteId, user, expiresInSeconds = COMMENTER_TOKEN_DEFAULT_TTL_SECONDS } = options;
  if (typeof siteId !== "string" || !siteId) throw invalidArgument("siteId is required");
  if (!user || typeof user !== "object") throw invalidArgument("user is required");
  if (typeof user.id !== "string" || !user.id || user.id.length > 256)
    throw invalidArgument("user.id must be a string of 1 to 256 characters");
  if (typeof user.name !== "string") throw invalidArgument("user.name must be a string");
  if (!Number.isInteger(expiresInSeconds) || expiresInSeconds < 1)
    throw invalidArgument("expiresInSeconds must be a whole number of seconds, at least 1");
  const avatarUrl = optionalText(user.avatarUrl, "user.avatarUrl");
  const email = optionalText(user.email, "user.email");
  const token = await signCommenterToken({
    apiKey,
    siteId,
    user: {
      id: user.id,
      name: user.name,
      ...(avatarUrl === undefined ? {} : { avatarUrl }),
      ...(email === undefined ? {} : { email }),
    },
    expiresInSeconds,
    now,
  });
  return {
    token,
    expiresAt: now + Math.min(expiresInSeconds, COMMENTER_TOKEN_MAX_TTL_SECONDS) * 1000,
  };
};
