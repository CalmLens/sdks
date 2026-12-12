/**
 * Counts each author's removed messages over a sliding window, in memory. Bounded in the number
 * of authors: the one seen least recently is forgotten first.
 */
export class Strikes {
  readonly #authors = new Map<string, number[]>();

  constructor(
    readonly windowMs: number,
    readonly maxAuthors = 50_000,
  ) {}

  /** Records a strike and returns the author's strikes within the window, this one included. */
  add(authorId: string, now = Date.now()): number {
    const recent = this.#recent(authorId, now);
    recent.push(now);
    this.#authors.delete(authorId);
    this.#authors.set(authorId, recent);
    if (this.#authors.size > this.maxAuthors) {
      const oldest = this.#authors.keys().next().value;
      if (oldest !== undefined) this.#authors.delete(oldest);
    }
    return recent.length;
  }

  count(authorId: string, now = Date.now()): number {
    return this.#recent(authorId, now).length;
  }

  /** Clears an author's strikes, such as once they are banned. */
  clear(authorId: string): void {
    this.#authors.delete(authorId);
  }

  #recent(authorId: string, now: number): number[] {
    return (this.#authors.get(authorId) ?? []).filter((at) => now - at < this.windowMs);
  }
}
