import type { Asset } from "calmlens";
import { CalmLensError, type CalmLensServerClient } from "calmlens/server";
import {
  type CloudinaryApi,
  type CloudinaryResource,
  type CloudinaryUploadWebhook,
  isResourceType,
  type ResourceType,
} from "./cloudinaryApi.js";
import { type Outcome, outcomeOf } from "./decisions.js";

export interface ModerationOptions {
  /** Whether age-restricted content is allowed. Default `hold`: Cloudinary has no age check. */
  ageRestricted: "show" | "hold";
  /** What happens when CalmLens can't be reached: `hold` (the default) or `show` unmoderated. */
  onError: "show" | "hold";
  /** Which Cloudinary resource types are sent to CalmLens. */
  resourceTypes: readonly ResourceType[];
  /** Tag added while an asset is held by CalmLens, and removed when approved. */
  heldTag: string;
  /** Whether holding an asset also sets token-based `access_control` (requires restricted delivery support). */
  restrictAccess: boolean;
}

export const defaultModerationOptions: ModerationOptions = {
  ageRestricted: "hold",
  onError: "hold",
  resourceTypes: ["image", "video"],
  heldTag: "calmlens_held",
  restrictAccess: false,
};

export interface Logger {
  info(message: string): void;
  error(message: string): void;
}

const PREFIX = "cloudinary";

/**
 * The external ID of a Cloudinary upload in CalmLens:
 * `cloudinary/<cloudName>/<resourceType>/<deliveryType>/<version>/<encodedPublicId>`.
 */
export const externalIdFor = (
  cloudName: string,
  resourceType: ResourceType,
  deliveryType: string,
  publicId: string,
  version: number | string = 0,
) =>
  [
    PREFIX,
    cloudName,
    resourceType,
    deliveryType,
    String(version || 0),
    encodeURIComponent(publicId),
  ].join("/");

export const parseExternalId = (externalId: string | null | undefined) => {
  const parts = externalId?.split("/");
  if (parts?.length !== 6 || parts[0] !== PREFIX) return null;
  const [, cloudName, resourceType, deliveryType, version, encodedPublicId] = parts as [
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  if (!cloudName || !isResourceType(resourceType) || !deliveryType || !version || !encodedPublicId)
    return null;
  try {
    const publicId = decodeURIComponent(encodedPublicId);
    if (!publicId) return null;
    return { cloudName, resourceType, deliveryType, version, publicId };
  } catch {
    return null;
  }
};

export type ModerationResult = "held" | "released" | "none";

const isHttpUrl = (value: unknown): value is string => {
  if (typeof value !== "string" || !value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
};

const moderationStatusOf = (
  resource: Pick<CloudinaryResource, "moderation" | "moderation_status">,
): string | undefined => {
  const manual = resource.moderation?.find((entry) => entry.kind === "manual");
  if (manual?.status) return manual.status;
  return resource.moderation_status ?? resource.moderation?.[0]?.status;
};

/**
 * Moderates uploaded Cloudinary media against your CalmLens policy. Content CalmLens blocks (or
 * hasn't decided yet) is marked `rejected` in Cloudinary and tagged `calmlens_held`. Later
 * reviewer decisions reject newly blocked assets or approve and untag held assets once allowed.
 */
export class CloudinaryModerator {
  readonly options: ModerationOptions;

  constructor(
    readonly cloudinary: CloudinaryApi,
    readonly client: CalmLensServerClient,
    options: Partial<ModerationOptions> = {},
    readonly log: Logger = { info: () => {}, error: (message) => console.error(message) },
  ) {
    this.options = { ...defaultModerationOptions, ...options };
  }

  async #existing(externalId: string): Promise<Asset | null> {
    try {
      return await this.client.assets.retrieveByExternalId({ externalId });
    } catch (error) {
      if (CalmLensError.isCalmLensError(error) && error.code === "asset/not-found") return null;
      throw error;
    }
  }

  async #classify(
    resourceType: ResourceType,
    upload: CloudinaryUploadWebhook,
    sourceUrl: string,
    externalId: string,
  ): Promise<Outcome> {
    const publicId = upload.public_id!;
    const metadata: Record<string, string> = {
      "cloudinary.public_id": publicId,
      "cloudinary.resource_type": resourceType,
      ...(upload.asset_id ? { "cloudinary.asset_id": upload.asset_id } : {}),
    };
    try {
      const asset =
        (await this.#existing(externalId)) ??
        (await this.client.assets.classify({
          url: sourceUrl,
          name: publicId,
          externalId,
          metadata,
        }));
      return outcomeOf(asset, this.options);
    } catch (error) {
      if (CalmLensError.isCalmLensError(error) && error.code === "asset/duplicate-external-id") {
        const asset = await this.#existing(externalId);
        if (asset) return outcomeOf(asset, this.options);
      }
      this.log.error(
        `calmlens-cloudinary: couldn't moderate ${resourceType} ${publicId}: ${(error as Error).message}`,
      );
      return this.options.onError;
    }
  }

  #hasHeldTag(resource: Pick<CloudinaryResource, "tags">) {
    return (resource.tags ?? []).includes(this.options.heldTag);
  }

  async #hold(resourceType: ResourceType, deliveryType: string, resource: CloudinaryResource) {
    const tags = resource.tags ?? [];
    const nextTags = tags.includes(this.options.heldTag) ? tags : [...tags, this.options.heldTag];
    await this.cloudinary.updateResource(resourceType, deliveryType, resource.public_id, {
      moderationStatus: "rejected",
      tags: nextTags,
      ...(this.options.restrictAccess ? { accessControl: [{ access_type: "token" }] } : {}),
      invalidate: true,
    });
    this.log.info(`calmlens-cloudinary: held ${resourceType} ${resource.public_id}`);
  }

  async #release(resourceType: ResourceType, deliveryType: string, resource: CloudinaryResource) {
    const nextTags = (resource.tags ?? []).filter((tag) => tag !== this.options.heldTag);
    await this.cloudinary.updateResource(resourceType, deliveryType, resource.public_id, {
      moderationStatus: "approved",
      tags: nextTags,
      ...(this.options.restrictAccess ? { accessControl: [{ access_type: "anonymous" }] } : {}),
      invalidate: true,
    });
    this.log.info(`calmlens-cloudinary: approved ${resourceType} ${resource.public_id}`);
  }

  /** Moderates an uploaded Cloudinary resource described by an `upload` webhook notification. */
  async moderate(upload: CloudinaryUploadWebhook): Promise<ModerationResult> {
    if (!isResourceType(upload.resource_type)) return "none";
    const resourceType = upload.resource_type;
    if (!this.options.resourceTypes.includes(resourceType)) return "none";
    if (typeof upload.public_id !== "string" || !upload.public_id) return "none";
    const sourceUrl = isHttpUrl(upload.secure_url)
      ? upload.secure_url
      : isHttpUrl(upload.url)
        ? upload.url
        : null;
    if (!sourceUrl) return "none";

    const deliveryType = upload.type || "upload";
    const version = upload.version ?? 0;
    const externalId = externalIdFor(
      this.cloudinary.cloudName,
      resourceType,
      deliveryType,
      upload.public_id,
      version,
    );
    const outcome = await this.#classify(resourceType, upload, sourceUrl, externalId);

    const current = await this.cloudinary.getResource(resourceType, deliveryType, upload.public_id);
    if (!current) return "none";
    if (
      String(version) !== "0" &&
      current.version !== undefined &&
      String(current.version) !== String(version)
    ) {
      return "none";
    }

    if (outcome === "show") {
      const currentStatus = moderationStatusOf(current);
      const uploadStatus = moderationStatusOf(upload);
      if (
        this.#hasHeldTag(current) ||
        currentStatus === "pending" ||
        currentStatus === "rejected" ||
        uploadStatus === "pending"
      ) {
        await this.#release(resourceType, deliveryType, current);
        return "released";
      }
      return "none";
    }

    await this.#hold(resourceType, deliveryType, current);
    return "held";
  }

  /**
   * Applies an asset's current CalmLens decision to the Cloudinary resource it came from,
   * provided the resource still exists at that version.
   */
  async apply(asset: Asset): Promise<ModerationResult> {
    const ref = parseExternalId(asset.externalId);
    if (!ref || ref.cloudName !== this.cloudinary.cloudName) return "none";
    const outcome = outcomeOf(asset, this.options);
    if (outcome === "pending") return "none";

    const current = await this.cloudinary.getResource(
      ref.resourceType,
      ref.deliveryType,
      ref.publicId,
    );
    if (!current) return "none";
    if (
      ref.version !== "0" &&
      current.version !== undefined &&
      String(current.version) !== ref.version
    ) {
      return "none";
    }

    const currentStatus = moderationStatusOf(current);
    if (outcome === "hold") {
      if (currentStatus === "rejected" && this.#hasHeldTag(current)) return "none";
      await this.#hold(ref.resourceType, ref.deliveryType, current);
      return "held";
    }

    if (this.#hasHeldTag(current) || currentStatus === "pending" || currentStatus === "rejected") {
      await this.#release(ref.resourceType, ref.deliveryType, current);
      return "released";
    }
    return "none";
  }
}
