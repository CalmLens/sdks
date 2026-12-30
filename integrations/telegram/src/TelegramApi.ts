import { imageDownload } from "@calmlens/chat-kit";

/** A Bot API call that failed, with Telegram's code and description. */
export class TelegramApiError extends Error {
  constructor(
    readonly errorCode: number,
    readonly description: string,
  ) {
    super(`Telegram answered ${errorCode}: ${description}`);
    this.name = "TelegramApiError";
  }
}

interface ApiAnswer<T> {
  ok: boolean;
  result?: T;
  error_code?: number;
  description?: string;
  parameters?: { retry_after?: number };
}

/** The longest file a bot can download through the Bot API. */
export const MAX_DOWNLOAD_BYTES = 20 * 1024 * 1024;

/**
 * The Bot API calls the bot makes. Every URL carries the bot's token, so nothing here is ever
 * handed to CalmLens: files are downloaded and their bytes uploaded.
 */
export class TelegramApi {
  constructor(
    private readonly options: {
      token: string;
      baseUrl?: string;
      fetch?: typeof fetch;
      sleep?: (ms: number) => Promise<void>;
    },
  ) {}

  get #base(): string {
    return this.options.baseUrl ?? "https://api.telegram.org";
  }

  async call<T>(
    method: string,
    params: Record<string, unknown>,
    { signal, attempt = 0 }: { signal?: AbortSignal; attempt?: number } = {},
  ): Promise<T> {
    const response = await (this.options.fetch ?? fetch)(
      `${this.#base}/bot${this.options.token}/${method}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(params),
        signal,
      },
    );
    const answer = (await response.json()) as ApiAnswer<T>;
    if (answer.ok) return answer.result as T;
    const retryAfter = answer.parameters?.retry_after;
    if (retryAfter !== undefined && attempt === 0) {
      await (this.options.sleep ?? Bun.sleep)(retryAfter * 1000);
      return this.call(method, params, { signal, attempt: attempt + 1 });
    }
    throw new TelegramApiError(answer.error_code ?? response.status, answer.description ?? "");
  }

  /** Downloads a file by its ID: `getFile`, then the file itself. */
  async readFile(fileId: string, type: string, signal: AbortSignal) {
    const file = await this.call<{ file_path?: string }>(
      "getFile",
      { file_id: fileId },
      { signal },
    );
    if (!file.file_path) throw new TelegramApiError(400, "the file can't be downloaded");
    const response = await (this.options.fetch ?? fetch)(
      `${this.#base}/file/bot${this.options.token}/${file.file_path}`,
      { signal },
    );
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw new TelegramApiError(response.status, "file download failed");
    }
    return imageDownload(response, type);
  }
}
