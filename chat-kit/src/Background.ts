/**
 * Work started after answering a platform, such as acting on a webhook: errors are logged rather
 * than thrown, and `idle` waits for what's running, for tests and a graceful shutdown.
 */
export class Background {
  readonly #running = new Set<Promise<void>>();

  constructor(private readonly log: Pick<Console, "error"> = console) {}

  run(description: string, work: () => Promise<void>): void {
    const task = work().catch((error) => this.log.error(description, error));
    this.#running.add(task);
    void task.finally(() => this.#running.delete(task));
  }

  async idle(): Promise<void> {
    while (this.#running.size > 0) await Promise.all(this.#running);
  }
}
