interface TrustedTypesPolicyLike {
  createHTML(input: string): string;
}

interface TrustedTypesFactoryLike {
  createPolicy(name: string, rules: { createHTML(input: string): string }): TrustedTypesPolicyLike;
}

let cachedPolicy: TrustedTypesPolicyLike | null | undefined;

const getPolicy = (): TrustedTypesPolicyLike | null => {
  if (cachedPolicy !== undefined) return cachedPolicy;
  cachedPolicy = null;
  const factory = (globalThis as { trustedTypes?: TrustedTypesFactoryLike }).trustedTypes;
  if (!factory || typeof factory.createPolicy !== "function") return cachedPolicy;
  try {
    cachedPolicy = factory.createPolicy("calmlens", { createHTML: (input) => input });
  } catch {
    cachedPolicy = null;
  }
  return cachedPolicy;
};

/**
 * Wraps SDK-generated SSR preview HTML through a `"calmlens"` Trusted Types policy when the host
 * exposes Trusted Types and allows the policy name. Falls back to the raw string otherwise.
 */
export const toTrustedHtml = (html: string): string => {
  const policy = getPolicy();
  return policy ? policy.createHTML(html) : html;
};
