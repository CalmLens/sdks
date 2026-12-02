import { invalidArgument } from "../client/CalmLensError";
import { GRANTS_SCHEMA, type PermissionGrant } from "../contract/Permissions.js";
export const MOCK_API_KEY_PREFIX = "sk_test_";

const toBase64Url = (value: string) =>
  btoa(value).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

const fromBase64Url = (value: string) => {
  const padded = value.padEnd(value.length + ((4 - (value.length % 4)) % 4), "=");
  return atob(padded.replaceAll("-", "+").replaceAll("_", "/"));
};

/**
 * Creates a mock API key holding `grants`. Throws `sdk/invalid-argument`, naming the grant, for
 * one the API doesn't accept, such as an unknown action.
 */
export const createMockApiKey = (grants: PermissionGrant[] = []) => {
  const parsed = GRANTS_SCHEMA.safeParse(grants);
  if (!parsed.success) {
    const [issue] = parsed.error.issues;
    const path = (issue?.path ?? []).map((segment) =>
      typeof segment === "number" ? segment : String(segment),
    );
    throw invalidArgument(
      `Invalid grant at ${["grants", ...path].join(".")}: ${issue?.message ?? parsed.error.message}`,
      { path },
    );
  }
  return `${MOCK_API_KEY_PREFIX}${toBase64Url(JSON.stringify(parsed.data))}`;
};
export const getMockApiKeyGrants = (apiKey: string): PermissionGrant[] => {
  if (!apiKey.startsWith(MOCK_API_KEY_PREFIX)) return [];
  try {
    return GRANTS_SCHEMA.parse(JSON.parse(fromBase64Url(apiKey.slice(MOCK_API_KEY_PREFIX.length))));
  } catch {
    return [];
  }
};

/**
 * The ID of every mock API key, as the `id` of the `actor` and `decidedBy` its requests record,
 * where CalmLens gives your key's own ID.
 */
export const MOCK_API_KEY_ID = "key_mock0000000000000000";
