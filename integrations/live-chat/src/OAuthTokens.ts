import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

/** The tokens a bot keeps between runs. */
export interface StoredTokens {
  accessToken: string | null;
  refreshToken: string;
  /** When the access token expires, in epoch milliseconds, or `null` when unknown. */
  expiresAt: number | null;
}

/** Reads and writes the bot's tokens as a JSON file only its user can read. */
export class TokenFile {
  constructor(readonly path: string) {}

  async read(): Promise<StoredTokens | null> {
    let raw: string;
    try {
      raw = await readFile(this.path, "utf8");
    } catch (error) {
      if ((error as { code?: string }).code === "ENOENT") return null;
      throw error;
    }
    const parsed = JSON.parse(raw) as Partial<StoredTokens>;
    if (typeof parsed.refreshToken !== "string" || !parsed.refreshToken) {
      throw new Error(`${this.path} holds no refreshToken`);
    }
    return {
      accessToken: typeof parsed.accessToken === "string" ? parsed.accessToken : null,
      refreshToken: parsed.refreshToken,
      expiresAt: typeof parsed.expiresAt === "number" ? parsed.expiresAt : null,
    };
  }

  async write(tokens: StoredTokens): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true, mode: 0o700 });
    await writeFile(this.path, `${JSON.stringify(tokens, null, 2)}\n`, { mode: 0o600 });
    await chmod(this.path, 0o600);
  }
}

/** The OAuth client the bot refreshes its tokens with. */
export interface OAuthClient {
  tokenUrl: string;
  clientId: string;
  /** Leave unset for a public client. */
  clientSecret?: string;
}

/** A refresh failed in a way only a new authorization fixes, such as a revoked grant. */
export class ReauthorizationRequired extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReauthorizationRequired";
  }
}

/** Refreshes access tokens shortly before they expire. */
const EXPIRY_MARGIN_MS = 60_000;

/**
 * A user access token that refreshes itself. The refresh token in the token file wins over the
 * one in the environment, since platforms rotate them: the environment's is only the first.
 */
export class OAuthTokens {
  readonly #client: OAuthClient;
  readonly #file: TokenFile | undefined;
  readonly #fetch: typeof fetch;
  readonly #initialRefreshToken: string | undefined;
  #tokens: StoredTokens | null = null;
  #refreshing: Promise<string> | null = null;

  constructor(options: {
    client: OAuthClient;
    /** Where rotated tokens are kept. Without one, they last only as long as the process. */
    file?: TokenFile;
    /** The first refresh token, such as from an environment variable. */
    refreshToken?: string;
    fetch?: typeof fetch;
  }) {
    this.#client = options.client;
    this.#file = options.file;
    this.#initialRefreshToken = options.refreshToken;
    this.#fetch = options.fetch ?? fetch;
  }

  /** A current access token, refreshed first when it has expired or is about to. */
  async accessToken(): Promise<string> {
    const tokens = await this.#load();
    if (
      tokens.accessToken &&
      (tokens.expiresAt === null || tokens.expiresAt - EXPIRY_MARGIN_MS > Date.now())
    ) {
      return tokens.accessToken;
    }
    return this.refresh();
  }

  /** Refreshes the access token now, such as after the platform refused it. One at a time. */
  refresh(): Promise<string> {
    this.#refreshing ??= this.#refresh().finally(() => {
      this.#refreshing = null;
    });
    return this.#refreshing;
  }

  async #load(): Promise<StoredTokens> {
    if (this.#tokens) return this.#tokens;
    const stored = await this.#file?.read();
    if (stored) {
      this.#tokens = stored;
    } else if (this.#initialRefreshToken) {
      this.#tokens = {
        accessToken: null,
        refreshToken: this.#initialRefreshToken,
        expiresAt: null,
      };
    } else {
      throw new ReauthorizationRequired(
        "No refresh token: run the authorize command or set the refresh token variable.",
      );
    }
    return this.#tokens;
  }

  async #refresh(): Promise<string> {
    const tokens = await this.#load();
    const body = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: tokens.refreshToken,
      client_id: this.#client.clientId,
      ...(this.#client.clientSecret && { client_secret: this.#client.clientSecret }),
    });
    const response = await this.#fetch(this.#client.tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body,
    });
    const text = await response.text();
    if (!response.ok) {
      const message = `Token refresh failed with ${response.status}: ${text.slice(0, 300)}`;
      // A refused grant (400 invalid_grant, or 401) needs the owner to authorize again.
      if (response.status === 400 || response.status === 401) {
        throw new ReauthorizationRequired(message);
      }
      throw new Error(message);
    }
    const parsed = JSON.parse(text) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    if (!parsed.access_token) throw new Error("Token refresh returned no access_token");
    this.#tokens = {
      accessToken: parsed.access_token,
      // Google keeps the refresh token and leaves it out; Twitch and Kick may rotate it.
      refreshToken: parsed.refresh_token ?? tokens.refreshToken,
      expiresAt:
        typeof parsed.expires_in === "number" ? Date.now() + parsed.expires_in * 1000 : null,
    };
    await this.#file?.write(this.#tokens);
    return parsed.access_token;
  }
}
