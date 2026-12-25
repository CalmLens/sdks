/** Default text with a customer's replacements, ignoring any left `undefined`. */
export const mergeText = <M extends Record<string, string>>(
  defaults: M,
  overrides: Partial<M> | undefined,
): M => {
  const result = { ...defaults };
  for (const [key, value] of Object.entries(overrides ?? {})) {
    if (value !== undefined) (result as Record<string, string>)[key] = value;
  }
  return result;
};

/** An error's own message, for an error a customer's code threw to be read. */
export const errorText = (error: unknown, fallback: string): string =>
  error instanceof Error && error.message ? error.message : fallback;
