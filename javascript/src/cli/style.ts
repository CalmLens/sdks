// Terminal colour for the CLI. Only a terminal gets it, so piped output, files and `--json` stay
// plain text. `NO_COLOR` (https://no-color.org) and `--no-color` turn it off anywhere, and
// `FORCE_COLOR` turns it on where the CLI can't tell, such as a CI log that shows colours.

/** Whether to colour what's written to `stream`. */
export const usesColor = (
  stream: { isTTY?: boolean },
  { env = process.env, disabled = false }: { env?: NodeJS.ProcessEnv; disabled?: boolean } = {},
): boolean => {
  if (disabled || env.NO_COLOR) return false;
  if (env.FORCE_COLOR !== undefined) return !["0", "false"].includes(env.FORCE_COLOR);
  return Boolean(stream.isTTY) && env.TERM !== "dumb";
};

const CODES = {
  bold: [1, 22],
  dim: [2, 22],
  red: [31, 39],
  green: [32, 39],
  yellow: [33, 39],
  cyan: [36, 39],
} as const;

export type Style = Record<keyof typeof CODES, (text: string) => string>;

export const createStyle = (color: boolean): Style =>
  Object.fromEntries(
    Object.entries(CODES).map(([name, [open, close]]) => [
      name,
      (text: string) => (color && text ? `\x1b[${open}m${text}\x1b[${close}m` : text),
    ]),
  ) as Style;

/** Leaves text as it is. */
export const PLAIN = createStyle(false);
