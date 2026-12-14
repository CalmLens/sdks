// The media picker's browser API client: lists a project's assets and folders with a signed
// `clct_…` client token with `read` capability (`clientTokens.sign`). No API key reaches the browser.

import type { ClientAsset, ClientAssetKind } from "../../contract/ClientAssets.js";
import { decodeClientToken } from "../../contract/ClientToken.js";
import { tokenRequestHeaders } from "../TokenRequest";

/** The API's default base URL. */
export const DEFAULT_PICKER_BASE_URL = "https://api.calmlens.com/v1";

/** The most assets asked for in one page. */
export const PICKER_PAGE_SIZE = 40;

export type PickedAsset = ClientAsset;
export type PickerAssetKind = ClientAssetKind;

export interface PickerFolder {
  id: string;
  name: string;
}

export interface PickerPage {
  items: PickedAsset[];
  folders: PickerFolder[];
  nextCursor: string | null;
}

/** An API refusal, with its error code (such as `client-token/expired`) and HTTP status. */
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

/** Returns a fresh client token from your server. */
export type PickerTokenSource = () => string | Promise<string>;

export interface PickerApiOptions {
  /** The project's ID, `proj_…`. */
  projectId: string;
  /** A client token from your server. Pass `getToken` or `tokenUrl` too, to renew it. */
  token?: string;
  /** Returns a fresh client token, called first when there is no `token` and once it expires. */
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
  /** The folder ID to list, `null` for the project root (or token root when omitted). */
  folderId?: string | null;
  search?: string;
  /** File types to list, as in an `<input accept>`: `image/*`, `video/mp4`. */
  accept?: string;
  cursor?: string | null;
  pageSize?: number;
}

const REFRESHABLE = new Set(["client-token/expired", "client-token/invalid"]);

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
      if (!tokenUrl) throw new PickerApiError("client-token/missing", "No client token");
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
          "client-token/refused",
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

  async #getJson<T>(url: string, token: string, signal?: AbortSignal): Promise<T> {
    let response: Response;
    try {
      response = await this.#fetch(url, {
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
      | (T & { code?: unknown; message?: unknown })
      | undefined;
    if (!response.ok) {
      throw new PickerApiError(
        typeof data?.code === "string" ? data.code : "sdk/http-error",
        typeof data?.message === "string" ? data.message : `HTTP ${response.status}`,
        response.status,
      );
    }
    return (data ?? {}) as T;
  }

  /** One page of assets and the folder's subfolders. */
  async list(query: PickerQuery, signal?: AbortSignal): Promise<PickerPage> {
    const base = (this.#options.baseUrl ?? DEFAULT_PICKER_BASE_URL).replace(/\/+$/, "");
    const projectPath = `/projects/${encodeURIComponent(this.#options.projectId)}`;
    const search = query.search?.trim();

    const send = async (token: string): Promise<PickerPage> => {
      const effectiveFolderId =
        query.folderId !== undefined
          ? query.folderId
          : (decodeClientToken(token)?.claims.r?.f ?? null);

      if (search) {
        const searchUrl = new URL(`${base}${projectPath}/assets/search`);
        searchUrl.searchParams.set("query", search);
        if (effectiveFolderId) searchUrl.searchParams.set("folderId", effectiveFolderId);
        if (query.accept) searchUrl.searchParams.set("accept", query.accept);
        if (query.cursor) searchUrl.searchParams.set("cursor", query.cursor);
        searchUrl.searchParams.set("pageSize", String(Math.min(query.pageSize ?? 20, 20)));
        const data = await this.#getJson<{
          items?: { asset: PickedAsset }[];
          nextCursor?: string | null;
        }>(searchUrl.href, token, signal);
        return {
          items: (data.items ?? []).map((entry) => entry.asset),
          folders: [],
          nextCursor: data.nextCursor ?? null,
        };
      }

      const assetsUrl = new URL(`${base}${projectPath}/assets`);
      assetsUrl.searchParams.set("folderId", effectiveFolderId ?? "null");
      if (query.accept) assetsUrl.searchParams.set("accept", query.accept);
      if (query.cursor) assetsUrl.searchParams.set("cursor", query.cursor);
      assetsUrl.searchParams.set("pageSize", String(query.pageSize ?? PICKER_PAGE_SIZE));

      const foldersPromise = query.cursor
        ? Promise.resolve<PickerFolder[]>([])
        : (() => {
            const foldersUrl = new URL(`${base}${projectPath}/folders`);
            if (effectiveFolderId) foldersUrl.searchParams.set("parentId", effectiveFolderId);
            foldersUrl.searchParams.set("pageSize", "100");
            return this.#getJson<{ items?: { id: string; name: string }[] }>(
              foldersUrl.href,
              token,
              signal,
            ).then((body) =>
              (body.items ?? []).map((folder) => ({ id: folder.id, name: folder.name })),
            );
          })();

      const [assetsData, folders] = await Promise.all([
        this.#getJson<{ items?: PickedAsset[]; nextCursor?: string | null }>(
          assetsUrl.href,
          token,
          signal,
        ),
        foldersPromise,
      ]);
      return {
        items: assetsData.items ?? [],
        folders,
        nextCursor: assetsData.nextCursor ?? null,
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
