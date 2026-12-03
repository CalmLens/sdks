// `calmlens ping`: round trips to the API's health check, which needs no key, as a baseline for
// the network between this machine and CalmLens. Each round trip's time minus the server's own
// `total` (from Server-Timing) is time spent outside CalmLens.
import {
  getClientOverheadMs,
  parseServerTiming,
  type ServerTiming,
} from "../client/CalmLensServerTiming";

export interface PingAttempt {
  /** From sending the request until its response arrived, in milliseconds. */
  roundTripMs: number;
  serverTiming: ServerTiming | null;
  clientOverheadMs: number | null;
}

export interface Spread {
  minMs: number;
  medianMs: number;
  maxMs: number;
}

export interface PingResult {
  url: string;
  attempts: PingAttempt[];
  roundTrip: Spread;
  /** The server's `total` over the round trips that reported one, or `null` when none did. */
  serverTotal: Spread | null;
}

export const DEFAULT_PING_COUNT = 5;
const PING_TIMEOUT_MS = 10_000;

const spread = (values: number[]): Spread => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return {
    minMs: sorted[0]!,
    medianMs: sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2,
    maxMs: sorted.at(-1)!,
  };
};

const round = (ms: number) => Math.round(ms * 10) / 10;

/** Times `count` requests, one after another, to `${baseUrl}/health-check`. */
export const ping = async ({
  baseUrl,
  count = DEFAULT_PING_COUNT,
  fetch: fetchImpl = fetch,
  onAttempt,
}: {
  baseUrl: string;
  count?: number;
  fetch?: typeof fetch;
  onAttempt?: (attempt: PingAttempt, index: number) => void;
}): Promise<PingResult> => {
  const url = `${baseUrl.replace(/\/+$/, "")}/health-check`;
  const attempts: PingAttempt[] = [];
  for (let index = 0; index < count; index++) {
    const started = performance.now();
    const response = await fetchImpl(url, {
      headers: { accept: "text/plain" },
      signal: AbortSignal.timeout(PING_TIMEOUT_MS),
    });
    await response.arrayBuffer();
    const roundTripMs = round(performance.now() - started);
    if (!response.ok) throw new Error(`${url} answered HTTP ${response.status}`);
    const serverTiming = parseServerTiming(response.headers.get("server-timing"));
    const overhead = getClientOverheadMs(roundTripMs, serverTiming);
    const attempt = {
      roundTripMs,
      serverTiming,
      clientOverheadMs: overhead === null ? null : round(overhead),
    };
    attempts.push(attempt);
    onAttempt?.(attempt, index);
  }
  const totals = attempts.flatMap(({ serverTiming }) =>
    serverTiming ? [serverTiming.totalMs] : [],
  );
  return {
    url,
    attempts,
    roundTrip: spread(attempts.map(({ roundTripMs }) => roundTripMs)),
    serverTotal: totals.length ? spread(totals) : null,
  };
};

const ms = (value: number) => `${round(value)} ms`;
const describeSpread = ({ minMs, medianMs, maxMs }: Spread) =>
  `min ${ms(minMs)} · median ${ms(medianMs)} · max ${ms(maxMs)}`;

/** One line for a round trip as it completes. */
export const formatPingAttempt = (attempt: PingAttempt, index: number) => {
  const { serverTiming, clientOverheadMs } = attempt;
  const detail =
    serverTiming && clientOverheadMs !== null
      ? `server ${ms(serverTiming.totalMs)}${serverTiming.cold ? " (cold)" : ""}, outside CalmLens ${ms(clientOverheadMs)}`
      : "no server timing";
  return `  ${index + 1}  ${ms(attempt.roundTripMs)}  (${detail})\n`;
};

/** The summary after the last round trip. */
export const formatPingSummary = (result: PingResult) =>
  [
    `Round trip:   ${describeSpread(result.roundTrip)}`,
    `Server total: ${result.serverTotal ? describeSpread(result.serverTotal) : "not reported"}`,
    "The rest of each round trip was spent outside CalmLens: the network, TLS and this machine.",
    "",
  ].join("\n");
