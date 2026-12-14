/** `fetch`, or a stand-in with its call signature (tests pass an in-memory Cloudinary). */
export type Fetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export type ResourceType = "image" | "video" | "raw";

export const isResourceType = (value: unknown): value is ResourceType =>
  value === "image" || value === "video" || value === "raw";

export interface CloudinaryModerationEntry {
  kind: string;
  status: string;
  updated_at?: string;
}

export interface CloudinaryAccessControlRule {
  access_type: "token" | "anonymous";
  start?: string;
  end?: string;
}

/** A resource as Cloudinary's Admin API returns it. */
export interface CloudinaryResource {
  asset_id?: string;
  public_id: string;
  resource_type?: string;
  type?: string;
  version?: number | string;
  format?: string;
  url?: string;
  secure_url?: string;
  tags?: string[];
  moderation?: CloudinaryModerationEntry[];
  moderation_status?: string;
  access_control?: CloudinaryAccessControlRule[];
  [field: string]: unknown;
}

/** An upload notification payload sent by Cloudinary's webhook. */
export interface CloudinaryUploadWebhook {
  notification_type?: string;
  asset_id?: string;
  public_id?: string;
  resource_type?: string;
  type?: string;
  version?: number | string;
  url?: string;
  secure_url?: string;
  moderation_kind?: string;
  moderation_status?: string;
  moderation?: CloudinaryModerationEntry[];
  [field: string]: unknown;
}

export interface UpdateResourceOptions {
  moderationStatus?: "approved" | "rejected";
  tags?: string[];
  accessControl?: CloudinaryAccessControlRule[];
  invalidate?: boolean;
}

/** Encodes each path segment of a Cloudinary public ID without encoding `/` separators. */
export const encodePublicId = (publicId: string) =>
  publicId.split("/").map(encodeURIComponent).join("/");

/** The few Admin API calls the integration makes, for one Cloudinary product environment. */
export class CloudinaryApi {
  readonly #base: string;
  readonly #authHeader: string;

  constructor(
    readonly cloudName: string,
    readonly apiKey: string,
    readonly apiSecret: string,
    readonly fetch: Fetch = globalThis.fetch,
    baseUrl = "https://api.cloudinary.com",
  ) {
    this.#base = `${baseUrl.replace(/\/+$/, "")}/v1_1/${encodeURIComponent(cloudName)}`;
    this.#authHeader = `Basic ${btoa(`${apiKey}:${apiSecret}`)}`;
  }

  #resourcePath(resourceType: ResourceType, deliveryType: string, publicId: string) {
    return `/resources/${resourceType}/${encodeURIComponent(deliveryType)}/${encodePublicId(publicId)}`;
  }

  async #request(method: "GET" | "POST", path: string, body?: URLSearchParams) {
    const response = await this.fetch(`${this.#base}${path}`, {
      method,
      headers: {
        authorization: this.#authHeader,
        ...(body === undefined ? {} : { "content-type": "application/x-www-form-urlencoded" }),
      },
      ...(body === undefined ? {} : { body: body.toString() }),
    });
    if (response.status === 404) return null;
    if (!response.ok)
      throw new Error(`Cloudinary ${method} ${path} failed with ${response.status}`);
    return (await response.json()) as CloudinaryResource;
  }

  /** Fetches a resource by type, delivery type, and public ID, or null if not found. */
  getResource(resourceType: ResourceType, deliveryType: string, publicId: string) {
    return this.#request("GET", this.#resourcePath(resourceType, deliveryType, publicId));
  }

  /** Updates moderation status, tags, access control, or CDN invalidation on a resource. */
  async updateResource(
    resourceType: ResourceType,
    deliveryType: string,
    publicId: string,
    options: UpdateResourceOptions,
  ) {
    const body = new URLSearchParams();
    if (options.moderationStatus !== undefined)
      body.set("moderation_status", options.moderationStatus);
    if (options.tags !== undefined) body.set("tags", options.tags.join(","));
    if (options.accessControl !== undefined)
      body.set("access_control", JSON.stringify(options.accessControl));
    if (options.invalidate) body.set("invalidate", "true");
    const updated = await this.#request(
      "POST",
      this.#resourcePath(resourceType, deliveryType, publicId),
      body,
    );
    if (!updated) throw new Error(`Cloudinary ${resourceType} ${publicId} is gone`);
    return updated;
  }
}
