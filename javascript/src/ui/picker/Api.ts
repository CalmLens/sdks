// The media picker's browser API client: lists a project's assets and folders, and changes them when
// allowed, with a signed `clct_…` client token (`clientTokens.sign`). No API key reaches the browser.

import type { ClientAsset, ClientAssetKind } from "../../contract/ClientAssets.js";
import { decodeClientToken } from "../../contract/ClientToken.js";
import type { ImageCrop } from "../cropper/CropArea";
import { tokenRequestHeaders } from "../TokenRequest";

/** The API's default base URL. */
export const DEFAULT_PICKER_BASE_URL = "https://api.calmlens.com/v1";

/** The most assets asked for in one page. */
export const PICKER_PAGE_SIZE = 40;

export interface PickedAsset extends ClientAsset {
  /**
   * The part of the image the reader kept, with the picker's `crop` option. The file itself isn't
   * changed: save this with the asset's ID, and show it with `cropTransform(crop)`.
   */
  crop?: ImageCrop;
}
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

/** What the client token lets its holder do besides list files. */
export interface PickerPermissions {
  upload: boolean;
  /** The uploader new files go through. */
  uploaderId?: string;
  /** Rename files and change their alt text. */
  update: boolean;
  delete: boolean;
  /** List files that are still being checked or unavailable. */
  includeUnavailable: boolean;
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
  /** File types to list, comma-separated: `image`, `video/mp4`, `.pdf`. */
  accept?: string;
  cursor?: string | null;
  pageSize?: number;
}

/** Renews a token this close to its expiry before an upload, which can take a while. */
const UPLOAD_TOKEN_MARGIN_MS = 60_000;

const REFRESHABLE = new Set(["client-token/expired", "client-token/invalid"]);

export class PickerApi {
  readonly #options: PickerApiOptions;
  readonly #fetch: PickerFetch;
  #token: string | undefined;
  #pendingToken: Promise<string> | undefined;
  /** The last token a file was uploaded with. */
  #uploadedWith: string | undefined;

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

  /** What the token allows, or `undefined` until there is one. */
  get permissions(): PickerPermissions | undefined {
    if (!this.#token) return undefined;
    const claims = decodeClientToken(this.#token)?.claims;
    return {
      upload: Boolean(claims?.u?.u),
      uploaderId: claims?.u?.u,
      update: claims?.w === true,
      delete: claims?.d === true,
      includeUnavailable: claims?.r?.s === true,
    };
  }

  /** Fetches the first token, when there's none yet and a way to get one. */
  async ready(): Promise<void> {
    if (!this.#token && this.#renewable) await this.#freshToken();
  }

  /** A token to upload one file with. A token that is spent or about to expire is renewed. */
  async uploadToken(): Promise<string> {
    const claims = this.#token ? decodeClientToken(this.#token)?.claims : undefined;
    const spent = claims?.u?.n !== undefined && this.#uploadedWith === this.#token;
    const expiring = claims !== undefined && claims.e < Date.now() + UPLOAD_TOKEN_MARGIN_MS;
    if (!this.#token || (this.#renewable && (spent || expiring))) await this.#freshToken();
    this.#uploadedWith = this.#token;
    return this.#token!;
  }

  async #send<T>(
    url: string,
    token: string,
    signal?: AbortSignal,
    method = "GET",
    body?: unknown,
  ): Promise<T> {
    let response: Response;
    try {
      response = await this.#fetch(url, {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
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

  get #projectUrl() {
    const base = (this.#options.baseUrl ?? DEFAULT_PICKER_BASE_URL).replace(/\/+$/, "");
    return `${base}/projects/${encodeURIComponent(this.#options.projectId)}`;
  }

  /** Calls `send` with the token, and again with a fresh one if it was refused. */
  async #withToken<T>(send: (token: string) => Promise<T>, signal?: AbortSignal): Promise<T> {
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

  /** The given files, without any the token can't list. */
  async get(ids: readonly string[], signal?: AbortSignal): Promise<PickedAsset[]> {
    if (!ids.length) return [];
    const url = new URL(`${this.#projectUrl}/assets`);
    url.searchParams.set("filter", `id=in=(${ids.map((id) => JSON.stringify(id)).join(",")})`);
    url.searchParams.set("pageSize", String(ids.length));
    const { items = [] } = await this.#withToken((token) => {
      if (this.permissions?.includeUnavailable) url.searchParams.set("includeUnavailable", "true");
      return this.#send<{ items?: PickedAsset[] }>(url.href, token, signal);
    }, signal);
    return items;
  }

  /** Renames a file or changes its alt text. The token needs `update`. */
  update(assetId: string, changes: { name?: string; altText?: string }): Promise<PickedAsset> {
    const url = `${this.#projectUrl}/assets/${encodeURIComponent(assetId)}`;
    return this.#withToken((token) =>
      this.#send<PickedAsset>(url, token, undefined, "PATCH", changes),
    );
  }

  /** Deletes a file. The token needs `delete`. */
  async delete(assetId: string): Promise<void> {
    const url = `${this.#projectUrl}/assets/${encodeURIComponent(assetId)}`;
    await this.#withToken((token) => this.#send(url, token, undefined, "DELETE"));
  }

  /** One page of assets and the folder's subfolders. */
  async list(query: PickerQuery, signal?: AbortSignal): Promise<PickerPage> {
    const search = query.search?.trim();

    return this.#withToken(async (token): Promise<PickerPage> => {
      const includeUnavailable = this.permissions?.includeUnavailable;
      const effectiveFolderId =
        query.folderId !== undefined
          ? query.folderId
          : (decodeClientToken(token)?.claims.r?.f ?? null);

      if (search) {
        const searchUrl = new URL(`${this.#projectUrl}/assets/search`);
        searchUrl.searchParams.set("query", search);
        if (effectiveFolderId) searchUrl.searchParams.set("folderId", effectiveFolderId);
        if (query.accept) searchUrl.searchParams.set("accept", query.accept);
        if (includeUnavailable) searchUrl.searchParams.set("includeUnavailable", "true");
        if (query.cursor) searchUrl.searchParams.set("cursor", query.cursor);
        searchUrl.searchParams.set("pageSize", String(Math.min(query.pageSize ?? 20, 20)));
        const data = await this.#send<{
          items?: { asset: PickedAsset }[];
          nextCursor?: string | null;
        }>(searchUrl.href, token, signal);
        return {
          items: (data.items ?? []).map((entry) => entry.asset),
          folders: [],
          nextCursor: data.nextCursor ?? null,
        };
      }

      const assetsUrl = new URL(`${this.#projectUrl}/assets`);
      assetsUrl.searchParams.set("folderId", effectiveFolderId ?? "null");
      if (query.accept) assetsUrl.searchParams.set("accept", query.accept);
      if (includeUnavailable) assetsUrl.searchParams.set("includeUnavailable", "true");
      if (query.cursor) assetsUrl.searchParams.set("cursor", query.cursor);
      assetsUrl.searchParams.set("pageSize", String(query.pageSize ?? PICKER_PAGE_SIZE));

      const foldersPromise = query.cursor
        ? Promise.resolve<PickerFolder[]>([])
        : (() => {
            const foldersUrl = new URL(`${this.#projectUrl}/folders`);
            if (effectiveFolderId) foldersUrl.searchParams.set("parentId", effectiveFolderId);
            foldersUrl.searchParams.set("pageSize", "100");
            return this.#send<{ items?: { id: string; name: string }[] }>(
              foldersUrl.href,
              token,
              signal,
            ).then((body) =>
              (body.items ?? []).map((folder) => ({ id: folder.id, name: folder.name })),
            );
          })();

      const [assetsData, folders] = await Promise.all([
        this.#send<{ items?: PickedAsset[]; nextCursor?: string | null }>(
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
    }, signal);
  }
}
