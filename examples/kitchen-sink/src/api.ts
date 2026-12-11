// The page's calls to its own server (server/api.ts). None of them carry the CalmLens API key.

import type { AssetSummary, KitchenSinkConfig, Reader } from "../server/api";

export type { AssetSummary, KitchenSinkConfig, Reader };

/** An error from the server, with the CalmLens (or app) error code when there is one. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string | undefined,
  ) {
    super(message);
  }
}

export const call = async <T>(
  path: string,
  init?: RequestInit & { json?: unknown },
): Promise<T> => {
  const { json, ...rest } = init ?? {};
  const response = await fetch(path, {
    ...rest,
    ...(json === undefined
      ? {}
      : { body: JSON.stringify(json), headers: { "content-type": "application/json" } }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(body.message ?? body.code ?? `HTTP ${response.status}`, body.code);
  }
  return body as T;
};

export const post = <T>(path: string, json: unknown = {}) =>
  call<T>(path, { method: "POST", json });

/** Retrieves an asset, holding each request until it is decided, until it settles. */
export const waitForAsset = async (assetId: string): Promise<AssetSummary> => {
  for (let attempt = 0; attempt < 12; attempt++) {
    const asset = await call<AssetSummary>(`/api/assets/${encodeURIComponent(assetId)}?wait=1`);
    if (asset.status === "completed" || asset.status === "failed") return asset;
  }
  return call<AssetSummary>(`/api/assets/${encodeURIComponent(assetId)}`);
};
