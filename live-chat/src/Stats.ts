import type { Log, Outcome } from "./LiveModerator.ts";

/**
 * Logs a summary of the messages checked every interval: how many, how many were removed, and how
 * long CalmLens took (median and 95th percentile), so latency can be watched without a log line
 * per message.
 */
export class Stats {
  #durations: number[] = [];
  #removed = 0;
  #failed = 0;

  constructor(readonly log: Log) {}

  readonly record = (outcome: Outcome): void => {
    this.#durations.push(outcome.moderationMs);
    if (outcome.enforcement.delete) this.#removed++;
    if (outcome.verdict?.reason === "failure") this.#failed++;
  };

  /** Logs the summary since the last flush, if any message was checked, and starts over. */
  flush(): void {
    if (this.#durations.length === 0) return;
    const sorted = this.#durations.toSorted((a, b) => a - b);
    const at = (fraction: number) =>
      sorted[Math.min(sorted.length - 1, Math.floor(fraction * sorted.length))];
    this.log.info("Messages checked", {
      messages: sorted.length,
      removed: this.#removed,
      failed: this.#failed,
      medianMs: at(0.5),
      p95Ms: at(0.95),
    });
    this.#durations = [];
    this.#removed = 0;
    this.#failed = 0;
  }

  /** Flushes every `intervalMs` until the returned function is called. */
  every(intervalMs: number): () => void {
    const timer = setInterval(() => this.flush(), intervalMs);
    timer.unref?.();
    return () => clearInterval(timer);
  }
}
