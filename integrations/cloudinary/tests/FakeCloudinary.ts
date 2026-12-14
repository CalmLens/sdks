import { createMockApiKey, MockCalmLensServerClient } from "calmlens/testing";
import {
  type CloudinaryAccessControlRule,
  CloudinaryApi,
  type CloudinaryResource,
  type CloudinaryUploadWebhook,
  type Fetch,
  type ResourceType,
} from "../src/cloudinaryApi.js";
import { CloudinaryModerator, type ModerationOptions } from "../src/moderation.js";

export const CLOUD_NAME = "demo-cloud";
export const API_KEY = "cld_key_123";
export const API_SECRET = "cld_secret_abc";
export const SAMPLE_IMAGE_URL = `https://res.cloudinary.com/${CLOUD_NAME}/image/upload/v1/folder/sample.jpg`;
export const SAMPLE_VIDEO_URL = `https://res.cloudinary.com/${CLOUD_NAME}/video/upload/v1/clips/intro.mp4`;
export const SAMPLE_RAW_URL = `https://res.cloudinary.com/${CLOUD_NAME}/raw/upload/v1/docs/file.txt`;

export interface RecordedUpdate {
  resourceType: ResourceType;
  deliveryType: string;
  publicId: string;
  moderationStatus?: string;
  tags?: string[];
  accessControl?: CloudinaryAccessControlRule[];
  invalidate?: boolean;
}

/** An in-memory Cloudinary Admin API for one product environment. */
export class FakeCloudinary {
  readonly resources = new Map<string, CloudinaryResource>();
  readonly updates: RecordedUpdate[] = [];
  readonly invalidations: string[] = [];

  #key(resourceType: string, deliveryType: string, publicId: string) {
    return `${resourceType}/${deliveryType}/${publicId}`;
  }

  add(
    publicId: string,
    options: {
      resourceType?: ResourceType;
      deliveryType?: string;
      version?: number;
      url?: string;
      tags?: string[];
      moderationStatus?: string;
      manualPending?: boolean;
    } = {},
  ): CloudinaryResource {
    const resourceType = options.resourceType ?? "image";
    const deliveryType = options.deliveryType ?? "upload";
    const version = options.version ?? 1;
    const secureUrl =
      options.url ??
      `https://res.cloudinary.com/${CLOUD_NAME}/${resourceType}/${deliveryType}/v${version}/${publicId}`;
    const moderation = options.manualPending
      ? [{ kind: "manual", status: "pending" }]
      : options.moderationStatus
        ? [{ kind: "manual", status: options.moderationStatus }]
        : undefined;
    const resource: CloudinaryResource = {
      asset_id: `asset_${publicId.replaceAll("/", "_")}`,
      public_id: publicId,
      resource_type: resourceType,
      type: deliveryType,
      version,
      url: secureUrl.replace(/^https:/, "http:"),
      secure_url: secureUrl,
      tags: options.tags ?? [],
      ...(moderation ? { moderation } : {}),
      ...(options.moderationStatus ? { moderation_status: options.moderationStatus } : {}),
    };
    this.resources.set(this.#key(resourceType, deliveryType, publicId), resource);
    return resource;
  }

  get(publicId: string, resourceType: ResourceType = "image", deliveryType = "upload") {
    return this.resources.get(this.#key(resourceType, deliveryType, publicId));
  }

  bumpVersion(publicId: string, resourceType: ResourceType = "image", deliveryType = "upload") {
    const resource = this.get(publicId, resourceType, deliveryType)!;
    resource.version = Number(resource.version ?? 1) + 1;
    return resource;
  }

  webhookFor(resource: CloudinaryResource): CloudinaryUploadWebhook {
    return {
      notification_type: "upload",
      asset_id: resource.asset_id,
      public_id: resource.public_id,
      resource_type: resource.resource_type,
      type: resource.type,
      version: resource.version,
      url: resource.url,
      secure_url: resource.secure_url,
      ...(resource.moderation ? { moderation: structuredClone(resource.moderation) } : {}),
    };
  }

  readonly fetch: Fetch = async (input, init) => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    const expectedAuth = `Basic ${btoa(`${API_KEY}:${API_SECRET}`)}`;
    if (headers.get("authorization") !== expectedAuth) return new Response("", { status: 401 });
    const prefix = `/v1_1/${CLOUD_NAME}/resources/`;
    if (url.origin !== "https://api.cloudinary.com" || !url.pathname.startsWith(prefix))
      return new Response("", { status: 404 });
    const rest = url.pathname.slice(prefix.length);
    const segments = rest.split("/");
    if (segments.length < 3) return new Response("", { status: 404 });
    const [resourceType, deliveryType, ...publicIdParts] = segments as [
      ResourceType,
      string,
      ...string[],
    ];
    const publicId = publicIdParts.map(decodeURIComponent).join("/");
    const resource = this.get(publicId, resourceType, decodeURIComponent(deliveryType));
    if (!resource) return new Response("", { status: 404 });

    const method = init?.method ?? "GET";
    if (method === "GET") return Response.json(resource);
    if (method !== "POST") return new Response("", { status: 405 });
    if (headers.get("content-type") !== "application/x-www-form-urlencoded")
      return new Response("", { status: 415 });

    const params = new URLSearchParams(String(init?.body ?? ""));
    const moderationStatus = params.get("moderation_status") ?? undefined;
    const rawTags = params.get("tags");
    const tags = rawTags === null ? undefined : rawTags ? rawTags.split(",") : [];
    const rawAccessControl = params.get("access_control");
    const accessControl = rawAccessControl
      ? (JSON.parse(rawAccessControl) as CloudinaryAccessControlRule[])
      : undefined;
    const invalidate = params.get("invalidate") === "true";

    if (moderationStatus !== undefined) {
      resource.moderation_status = moderationStatus;
      resource.moderation = [{ kind: "manual", status: moderationStatus }];
    }
    if (tags !== undefined) resource.tags = tags;
    if (accessControl !== undefined) resource.access_control = accessControl;
    if (invalidate) this.invalidations.push(publicId);

    this.updates.push({
      resourceType,
      deliveryType: decodeURIComponent(deliveryType),
      publicId,
      moderationStatus,
      tags,
      accessControl,
      invalidate,
    });
    return Response.json(resource);
  };
}

/** Served file bytes containing "forbidden" are blocked, "mature" age-restricted, and "slow" pending. */
export const createClient = () =>
  new MockCalmLensServerClient({
    apiKey: createMockApiKey(),
    mockOptions: {
      moderate: ({ content }) => {
        const text = content.text ?? new TextDecoder().decode(content.bytes ?? new Uint8Array());
        if (text.includes("slow")) return "pending";
        if (text.includes("mature")) return "age-restricted";
        return text.includes("forbidden") ? "blocked" : "allowed";
      },
    },
  });

export const setup = (options: Partial<ModerationOptions> = {}) => {
  const cloudinary = new FakeCloudinary();
  const client = createClient();
  const api = new CloudinaryApi(CLOUD_NAME, API_KEY, API_SECRET, cloudinary.fetch);
  const moderator = new CloudinaryModerator(api, client, options, {
    info: () => {},
    error: () => {},
  });
  return { cloudinary, client, api, moderator };
};

/** The latest event in the mock's feed. */
export const latestEvent = async (client: MockCalmLensServerClient) => {
  let last: Awaited<ReturnType<typeof client.events.list>>["items"][number] | undefined;
  for await (const event of client.events.list({ since: 0 })) last = event;
  if (!last) throw new Error("no events");
  return last;
};
