import type { TelegramUpdate } from "./handler.ts";
import type { TelegramApi } from "./TelegramApi.ts";

/** How long one `getUpdates` waits for updates, in seconds. */
const POLL_SECONDS = 50;

/**
 * Reads updates with `getUpdates` long polling and hands each to `onUpdate`, which mustn't
 * throw. Confirms each batch by asking for the next offset, so an update is handed over once.
 */
export class Poller {
  #offset: number | undefined;
  #stopped = false;
  readonly #abort = new AbortController();

  constructor(
    private readonly telegram: Pick<TelegramApi, "call">,
    private readonly onUpdate: (update: TelegramUpdate) => void,
    private readonly options: {
      log?: Pick<Console, "error">;
      sleep?: (ms: number) => Promise<void>;
    } = {},
  ) {}

  /** Fetches and hands over one batch of updates. */
  async pollOnce(): Promise<void> {
    const updates = await this.telegram.call<TelegramUpdate[]>(
      "getUpdates",
      {
        ...(this.#offset !== undefined && { offset: this.#offset }),
        timeout: POLL_SECONDS,
        allowed_updates: ["message", "edited_message"],
      },
      { signal: this.#abort.signal },
    );
    for (const update of updates) {
      this.#offset = update.update_id + 1;
      this.onUpdate(update);
    }
  }

  /** Polls until `stop`, waiting 5 seconds after a failed poll. */
  async run(): Promise<void> {
    while (!this.#stopped) {
      try {
        await this.pollOnce();
      } catch (error) {
        if (this.#stopped) break;
        (this.options.log ?? console).error("Couldn't read Telegram updates", error);
        await (this.options.sleep ?? Bun.sleep)(5_000);
      }
    }
  }

  stop(): void {
    this.#stopped = true;
    this.#abort.abort();
  }
}
