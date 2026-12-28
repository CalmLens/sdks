/** Default text with a customer's replacements, ignoring any left `undefined`. */
export const mergeText = <M extends object>(defaults: M, overrides: Partial<M> | undefined): M => {
  if (!overrides) return defaults;
  const given = Object.entries(overrides).filter(([, value]) => value !== undefined);
  return { ...defaults, ...Object.fromEntries(given) };
};

/** Fills a message's `{name}` placeholders, leaving any with no value as they are. */
export const formatMessage = (
  message: string,
  values: Record<string, string | number> = {},
): string =>
  message.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.hasOwn(values, name) ? String(values[name]) : match,
  );

/** An error's own message, for an error a customer's code threw to be read. */
export const errorText = (error: unknown, fallback: string): string =>
  error instanceof Error && error.message ? error.message : fallback;
