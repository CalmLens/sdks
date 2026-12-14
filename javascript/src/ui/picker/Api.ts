// The media picker's browser API client: lists a project's assets and folders with a picker token,
// a short-lived, read-only grant your server creates for one project (`projects.createPickerToken`).
// No API key reaches the browser. The shapes are the API's own (shared/PickerApi.ts).

import type { PickerPage } from "../../contract/PickerApi.js";
import { tokenRequestHeaders } from "../TokenRequest";

/** The API's default base URL. */
export const DEFAULT_PICKER_BASE_URL = "https://api.calmlens.com/v1";

/** The most assets asked for in one page. */
export const PICKER_PAGE_SIZE = 40;

export type {
  PickedAsset,
  PickerAssetKind,
  PickerFolder,
  PickerPage,
} from "../../contract/PickerApi.js";

/** An API refusal, with its error code (such as `picker/token-expired`) and HTTP status. */
export class PickerApiError extends Error {
  readonly code: string;
  readonly status: number | undefined;
  constructor(code: string, message: string, status?: number) {
    super(message);
    this.name = "PickerApiError";
    this.code = code;
    this.status = status;
  }
}

/** The part of `fetch` the picker calls. */
export type PickerFetch = (url: string, init: RequestInit) => Promise<Response>;

/** Returns a fresh picker token from your server. */
export type PickerTokenSource = () => string | Promise<string>;

export interface PickerApiOptions {
  /** The project's ID, `proj_…`. */
  projectId: string;
  /** A picker token from your server. Pass `getToken` or `tokenUrl` too, to renew it. */
  token?: string;
  /** Returns a fresh picker token, called first when there is no `token` and once it expires. */
  getToken?: PickerTokenSource;
  /**
   * An endpoint on your server that returns `{ token }`. It receives a `POST` with the project's
   * `{ projectId }` as JSON. Use `getToken` instead for anything more custom.
   */
  tokenUrl?: string;
  /** The API's base URL, `https://api.calmlens.com/v1` by default. */
  baseUrl?: string;
  fetch?: PickerFetch;
}

export interface PickerQuery {
  /** The folder to list, `/` for the top. Ignored while searching, which covers every folder. */
  folder?: string;
  search?: string;
  /** File types to list, as in an `<input accept>`: `image/*`, `video/mp4`. */
  accept?: string;
  cursor?: string | null;
  limit?: number;
}

/** The browser route the picker lists from, beneath the API's base URL. */
export const pickerAssetsPath = (projectId: string) =>
  `/projects/${encodeURIComponent(projectId)}/picker/assets`;

const REFRESHABLE = new Set(["picker/token-expired", "picker/token-invalid"]);

export class PickerApi {
  readonly #options: PickerApiOptions;
  readonly #fetch: PickerFetch;
  #token: string | undefined;
  #pendingToken: Promise<string> | undefined;

  constructor(options: PickerApiOptions) {
    this.#options = options;
    this.#token = options.token;
    this.#fetch = options.fetch ?? ((url, init) => globalThis.fetch(url, init));
  }

  get #renewable() {
    return Boolean(this.#options.getToken || this.#options.tokenUrl);
  }

  async #freshToken(signal?: AbortSignal): Promise<string> {
    this.#pendingToken ??= (async () => {
      const { getToken, tokenUrl, projectId } = this.#options;
      if (getToken) return await getToken();
      if (!tokenUrl) throw new PickerApiError("picker/token-missing", "No picker token");
      const response = await this.#fetch(tokenUrl, {
        method: "POST",
        headers: tokenRequestHeaders(tokenUrl),
        body: JSON.stringify({ projectId }),
        credentials: "same-origin",
        signal,
      });
      const body = (await response.json().catch(() => ({}))) as { token?: unknown };
      if (!response.ok || typeof body.token !== "string") {
        throw new PickerApiError(
          "picker/token-refused",
          `Your token endpoint answered ${response.status} without a token`,
          response.status,
        );
      }
      return body.token;
    })().finally(() => {
      this.#pendingToken = undefined;
    });
    this.#token = await this.#pendingToken;
    return this.#token;
  }

  /** One page of assets and the folder's subfolders. */
  async list(query: PickerQuery, signal?: AbortSignal): Promise<PickerPage> {
    const base = (this.#options.baseUrl ?? DEFAULT_PICKER_BASE_URL).replace(/\/+$/, "");
    const url = new URL(`${base}${pickerAssetsPath(this.#options.projectId)}`);
    const search = query.search?.trim();
    if (search) url.searchParams.set("search", search);
    else url.searchParams.set("folder", query.folder ?? "/");
    if (query.accept) url.searchParams.set("accept", query.accept);
    if (query.cursor) url.searchParams.set("cursor", query.cursor);
    url.searchParams.set("limit", String(query.limit ?? PICKER_PAGE_SIZE));

    const send = async (token: string) => {
      let response: Response;
      try {
        response = await this.#fetch(url.href, {
          method: "GET",
          headers: { authorization: `Bearer ${token}` },
          signal,
        });
      } catch (error) {
        if (signal?.aborted) throw error;
        throw new PickerApiError(
          "sdk/network-error",
          error instanceof Error ? error.message : String(error),
        );
      }
      const data = (await response.json().catch(() => undefined)) as
        | (PickerPage & { code?: unknown; message?: unknown })
        | undefined;
      if (!response.ok) {
        throw new PickerApiError(
          typeof data?.code === "string" ? data.code : "sdk/http-error",
          typeof data?.message === "string" ? data.message : `HTTP ${response.status}`,
          response.status,
        );
      }
      return {
        items: data?.items ?? [],
        folders: data?.folders ?? [],
        nextCursor: data?.nextCursor ?? null,
      };
    };

    const token = this.#token ?? (await this.#freshToken(signal));
    try {
      return await send(token);
    } catch (error) {
      if (error instanceof PickerApiError && REFRESHABLE.has(error.code) && this.#renewable) {
        return await send(await this.#freshToken(signal));
      }
      throw error;
    }
  }
}
