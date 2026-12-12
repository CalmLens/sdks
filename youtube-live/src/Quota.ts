import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

/** What each YouTube Data API call the bot makes costs, in quota units. */
export const COSTS = {
  "liveChatMessages.list": 5,
  "liveChatMessages.delete": 20,
  "liveChatBans.insert": 200,
  "liveBroadcasts.list": 1,
  "videos.list": 1,
  "channels.list": 1,
} as const;

export type Call = keyof typeof COSTS;

const PACIFIC = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Los_Angeles",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

const pacific = (now: number) => {
  const parts = Object.fromEntries(
    PACIFIC.formatToParts(now).map((part) => [part.type, part.value]),
  ) as Record<string, string>;
  return {
    day: `${parts.year}-${parts.month}-${parts.day}`,
    secondsIntoDay: Number(parts.hour) * 3600 + Number(parts.minute) * 60 + Number(parts.second),
  };
};

/** The Pacific day YouTube counts quota in, such as `2026-12-12`. */
export const pacificDay = (now: number) => pacific(now).day;

/** Milliseconds until YouTube's quota resets, at midnight Pacific time. */
export const msUntilReset = (now: number) =>
  (86_400 - pacific(now).secondsIntoDay) * 1000 - (now % 1000);

/**
 * The quota units the bot has spent today, kept in a file so a restart doesn't forget them.
 * YouTube counts quota per Google Cloud project and day (Pacific), so the bot keeps a reserve
 * for deleting and banning and spaces its polls to last the day's streaming.
 */
export class Quota {
  #day = "";
  #spent = 0;
  #liveMs = 0;
  #exhausted = false;
  #loaded = false;

  constructor(
    readonly dailyUnits: number,
    readonly file?: string,
    readonly now: () => number = Date.now,
  ) {}

  async load(): Promise<void> {
    if (this.#loaded) return;
    this.#loaded = true;
    if (!this.file) return;
    try {
      const stored = JSON.parse(await readFile(this.file, "utf8")) as {
        day?: string;
        spent?: number;
        liveMs?: number;
      };
      if (stored.day === pacificDay(this.now()) && typeof stored.spent === "number") {
        this.#day = stored.day;
        this.#spent = stored.spent;
        this.#liveMs = typeof stored.liveMs === "number" ? stored.liveMs : 0;
      }
    } catch (error) {
      if ((error as { code?: string }).code !== "ENOENT") throw error;
    }
  }

  /** Units spent today. */
  get spent(): number {
    this.#roll();
    return this.#spent;
  }

  /** Units left today, or 0 once YouTube said the quota was exceeded. */
  get remaining(): number {
    this.#roll();
    return this.#exhausted ? 0 : Math.max(0, this.dailyUnits - this.#spent);
  }

  /** Whether a call fits in the quota, leaving `reserve` units. */
  allows(call: Call, reserve = 0): boolean {
    return this.remaining - COSTS[call] >= reserve;
  }

  /** How long the bot has followed a live chat today, in milliseconds. */
  get liveMs(): number {
    this.#roll();
    return this.#liveMs;
  }

  async spend(call: Call): Promise<void> {
    this.#roll();
    this.#spent += COSTS[call];
    await this.#save();
  }

  /** Counts time spent following a live chat. */
  async addLive(ms: number): Promise<void> {
    this.#roll();
    this.#liveMs += ms;
    await this.#save();
  }

  async #save(): Promise<void> {
    if (!this.file) return;
    await mkdir(dirname(this.file), { recursive: true });
    await writeFile(
      this.file,
      JSON.stringify({ day: this.#day, spent: this.#spent, liveMs: this.#liveMs }),
    );
  }

  /** YouTube refused a call for quota: nothing more until the reset. */
  exhaust(): void {
    this.#roll();
    this.#exhausted = true;
  }

  #roll(): void {
    const day = pacificDay(this.now());
    if (day === this.#day) return;
    this.#day = day;
    this.#spent = 0;
    this.#liveMs = 0;
    this.#exhausted = false;
  }
}

/** However long a stream runs past the hours planned, polls are spread over at least this. */
const MIN_SPAN_MS = 15 * 60_000;

/**
 * The time between polls that makes the units left for polling last the hours of live chat
 * still planned for the day (never past the quota's reset), and never shorter than `minMs`.
 */
export const pollIntervalMs = (options: {
  quota: Quota;
  /** Units kept for deleting and banning. */
  reserve: number;
  /** Hours of live chat a day the quota must cover. */
  streamHours: number;
  minMs: number;
}): number => {
  const pollUnits = options.quota.remaining - options.reserve;
  const polls = Math.floor(pollUnits / COSTS["liveChatMessages.list"]);
  if (polls <= 0) return Number.POSITIVE_INFINITY;
  const planned = Math.max(MIN_SPAN_MS, options.streamHours * 3_600_000 - options.quota.liveMs);
  const span = Math.min(planned, msUntilReset(options.quota.now()));
  return Math.max(options.minMs, Math.ceil(span / polls));
};
