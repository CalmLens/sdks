/**
 * The time CalmLens itself spent on a request, read from its response's `Server-Timing` header.
 * The rest of an attempt's duration (`clientOverheadMs`) was spent outside CalmLens: the network,
 * TLS, sending the body and your own machine.
 */
export interface ServerTiming {
  /** The time CalmLens spent handling the request, in milliseconds. */
  totalMs: number;
  /**
   * Named parts of that time, in milliseconds, such as `db`, `moderation` or `upload-body` (the
   * time spent receiving an upload's body). Parts can overlap, so they needn't add up to the total.
   */
  phases: Record<string, number>;
  /** Whether the request was the first one a new CalmLens server instance handled. */
  cold: boolean;
}

const DURATION = /^[0-9]+(\.[0-9]+)?$/;

/** Splits `value` at `separator`, except inside double-quoted strings (where `\` escapes). */
const splitOutsideQuotes = (value: string, separator: string): string[] => {
  const parts: string[] = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < value.length; index++) {
    const char = value[index]!;
    if (quoted && char === "\\") {
      current += char + (value[index + 1] ?? "");
      index++;
      continue;
    }
    if (char === '"') quoted = !quoted;
    if (char === separator && !quoted) {
      parts.push(current);
      current = "";
    } else current += char;
  }
  parts.push(current);
  return parts;
};

const trim = (value: string) => value.replace(/^[ \t]+|[ \t]+$/g, "");

/**
 * The timing in a `Server-Timing` header, or `null` when there is no header or it has no valid
 * `total`. Never throws: metrics it can't read are left out.
 */
export const parseServerTiming = (header: string | null | undefined): ServerTiming | null => {
  if (typeof header !== "string") return null;
  const durations = new Map<string, number | undefined>();
  for (const metric of splitOutsideQuotes(header, ",")) {
    const [rawName = "", ...params] = splitOutsideQuotes(metric, ";");
    const name = trim(rawName);
    if (!name || durations.has(name)) continue;
    let dur: string | undefined;
    for (const param of params) {
      const equals = param.indexOf("=");
      const key = trim(equals === -1 ? param : param.slice(0, equals)).toLowerCase();
      if (key === "dur") {
        dur = equals === -1 ? "" : trim(param.slice(equals + 1));
        break;
      }
    }
    durations.set(name, dur !== undefined && DURATION.test(dur) ? Number(dur) : undefined);
  }
  const totalMs = durations.get("total");
  if (totalMs === undefined) return null;
  const phases: Record<string, number> = {};
  for (const [name, durationMs] of durations) {
    if (name !== "total" && name !== "cold" && durationMs !== undefined) phases[name] = durationMs;
  }
  return { totalMs, phases, cold: durations.has("cold") };
};

/** The part of an attempt's duration spent outside CalmLens, or `null` without server timing. */
export const getClientOverheadMs = (durationMs: number, serverTiming: ServerTiming | null) =>
  serverTiming === null ? null : Math.max(0, durationMs - serverTiming.totalMs);
