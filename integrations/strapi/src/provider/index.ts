import { Readable } from "node:stream";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import type { Asset } from "calmlens";
import { CalmLensError, CalmLensServerClient } from "calmlens/server";
import { type Outcome, outcomeOf } from "../server/decisions";

/** The file Strapi's upload service gives a provider, which sets its `url` and `provider_metadata`. */
export interface StrapiFile {
  name: string;
  hash: string;
  ext?: string;
  mime: string;
  width?: number | null;
  height?: number | null;
  url?: string;
  buffer?: Buffer | Uint8Array;
  stream?: NodeJS.ReadableStream;
  provider_metadata?: Record<string, unknown> | null;
}

export interface CalmLensUploadOptions {
  apiKey: string;
  projectId: string;
  /** An uploader whose folder, file types, size limit, moderation policy and processing apply. */
  uploaderId?: string;
  /** How long an upload waits for CalmLens's decision before it's stored undecided. Default 30 s. */
  waitSeconds?: number;
  /** Whether age-restricted media is accepted. Default `hold`: it's refused. */
  ageRestricted?: "show" | "hold";
  /** Overrides for a CalmLens development instance; leave unset in production. */
  baseUrl?: string;
  cdnBaseUrl?: string;
  /** For tests: a client to use instead of one built from the options above. */
  client?: CalmLensServerClient;
}

/** Builds the error Strapi shows in the Media Library, such as `@strapi/utils`' `ApplicationError`. */
export type UploadError = (message: string, details: Record<string, unknown>) => Error;

const defaultError: UploadError = (message, details) => {
  try {
    // Strapi apps always have @strapi/utils; its errors reach the admin with their message.
    const { errors } = require("@strapi/utils") as {
      errors: { ApplicationError: new (message: string, details: unknown) => Error };
    };
    return new errors.ApplicationError(message, details);
  } catch {
    return Object.assign(new Error(message), { details });
  }
};

/**
 * Strapi names each image format it generates (`thumbnail`, `small`, a breakpoint) by prefixing
 * the original's hash: `thumbnail_<hash>`. The original's asset serves those, resized by the CDN.
 */
const formatOf = (hash: string, originals: Map<string, Promise<string | null>>) => {
  const separator = hash.indexOf("_");
  if (separator < 1) return null;
  const original = originals.get(hash.slice(separator + 1));
  return original ? { original } : null;
};

const toBody = (file: StrapiFile) => {
  if (file.buffer) return { uint8Array: new Uint8Array(file.buffer), type: file.mime };
  if (file.stream)
    return {
      data: Readable.toWeb(
        file.stream as Readable,
      ) as WebReadableStream<Uint8Array> as unknown as ReadableStream<Uint8Array>,
      type: file.mime,
    };
  throw new Error("calmlens: the file has no content");
};

/**
 * A Strapi upload provider that stores Media Library files in CalmLens and serves them from its
 * CDN. Each upload waits for CalmLens's decision: media the policy doesn't allow is refused with
 * the reason, and the CDN never delivers it. Media still undecided after `waitSeconds` is stored;
 * if CalmLens later blocks it, the CDN stops delivering it.
 */
export const createProvider = (
  options: CalmLensUploadOptions,
  error: UploadError = defaultError,
) => {
  if (!options.client && (!options.apiKey || !options.projectId))
    throw new Error(
      "calmlens upload provider: set providerOptions.apiKey and providerOptions.projectId",
    );
  const client =
    options.client ??
    new CalmLensServerClient({
      apiKey: options.apiKey,
      projectId: options.projectId,
      ...(options.baseUrl ? { baseUrl: options.baseUrl } : {}),
      ...(options.cdnBaseUrl ? { cdnBaseUrl: options.cdnBaseUrl } : {}),
    });
  const timeoutMs = (options.waitSeconds ?? 30) * 1000;
  const ageRestricted = options.ageRestricted ?? "hold";
  /** Originals being uploaded in this process, by hash, so their formats reuse their asset. */
  const originals = new Map<string, Promise<string | null>>();

  const decide = async (asset: Asset): Promise<{ asset: Asset; outcome: Outcome }> => {
    let decided = asset;
    if (outcomeOf(asset, { ageRestricted }) === "pending") {
      try {
        decided = await client.assets.waitForDecision({ assetId: asset.id, timeoutMs });
      } catch (cause) {
        if (!(CalmLensError.isCalmLensError(cause) && cause.code === "sdk/timeout")) throw cause;
      }
    }
    return { asset: decided, outcome: outcomeOf(decided, { ageRestricted }) };
  };

  const uploadOriginal = async (file: StrapiFile): Promise<string | null> => {
    const created = await client.assets.create({
      name: `${file.name}`,
      content: toBody(file),
      ...(options.uploaderId
        ? { uploaderId: options.uploaderId }
        : { visibility: "public" as const }),
      metadata: [{ id: "strapi.hash", value: file.hash }],
    });
    const { asset, outcome } = await decide(created);
    if (outcome === "hold") {
      // Nothing in Strapi refers to it, so it isn't kept.
      await client.assets.delete({ assetId: asset.id }).catch(() => undefined);
      throw error("CalmLens didn't allow this file, so it wasn't uploaded.", {
        calmlens: { decision: asset.classification.moderation.decision },
      });
    }
    file.url = client.cdn.getAssetUrl({ assetId: asset.id, resource: "original" });
    file.provider_metadata = { assetId: asset.id };
    return asset.id;
  };

  const upload = async (file: StrapiFile): Promise<void> => {
    const format = formatOf(file.hash, originals);
    const assetId = format ? await format.original.catch(() => null) : null;
    if (format && assetId) {
      // A generated format of an upload CalmLens already decided: the CDN resizes the original.
      file.url = client.cdn.getAssetUrl({
        assetId,
        resource: "rendered",
        transform: {
          fit: "scale-down",
          ...(file.width ? { width: file.width } : {}),
          ...(file.height ? { height: file.height } : {}),
        },
      });
      file.provider_metadata = { assetId, format: true };
      return;
    }
    const pending = uploadOriginal(file);
    originals.set(file.hash, pending);
    try {
      await pending;
    } finally {
      // Strapi generates formats right after the original; forget it once they've had the chance.
      setTimeout(() => originals.delete(file.hash), 60_000).unref?.();
    }
  };

  return {
    upload,
    uploadStream: upload,
    async delete(file: StrapiFile): Promise<void> {
      const metadata = file.provider_metadata ?? {};
      // A format shares its original's asset, which goes when the original does.
      if (metadata.format || typeof metadata.assetId !== "string") return;
      try {
        await client.assets.delete({ assetId: metadata.assetId });
      } catch (cause) {
        if (!(CalmLensError.isCalmLensError(cause) && cause.code === "asset/not-found"))
          throw cause;
      }
    },
  };
};

export default {
  init: (options: CalmLensUploadOptions) => createProvider(options),
};
