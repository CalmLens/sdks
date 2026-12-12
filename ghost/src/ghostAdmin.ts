import { createHmac } from "node:crypto";

/** `fetch`, or a stand-in with its call signature. */
export type Fetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export type GhostResource = "posts" | "pages";

/** A post or page, as the Admin API returns it with `formats=html` and `include=tags`. */
export interface GhostPost {
  id: string;
  uuid?: string;
  title?: string | null;
  custom_excerpt?: string | null;
  html?: string | null;
  feature_image?: string | null;
  feature_image_alt?: string | null;
  feature_image_caption?: string | null;
  status: string;
  updated_at: string;
  url?: string;
  tags?: { id?: string; name: string }[];
}

export interface GhostMember {
  id: string;
  uuid: string;
  email: string;
  name?: string | null;
}

/** The Admin API's error, with its HTTP status. */
export class GhostAdminError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

const base64Url = (value: Buffer | string) => Buffer.from(value).toString("base64url");

/**
 * A short-lived Admin API token: an HS256 JWT signed with the integration's secret, as Ghost's
 * Admin API asks for. The key is the integration's Admin API key, `<id>:<hex secret>`.
 */
export const adminToken = (adminApiKey: string, nowSeconds = Math.floor(Date.now() / 1000)) => {
  const [id, secret] = adminApiKey.split(":");
  if (!id || !secret || !/^[0-9a-f]+$/i.test(secret))
    throw new Error("calmlens-ghost: the Admin API key must look like <id>:<hex secret>");
  const header = base64Url(JSON.stringify({ alg: "HS256", kid: id, typ: "JWT" }));
  const payload = base64Url(
    JSON.stringify({ iat: nowSeconds, exp: nowSeconds + 300, aud: "/admin/" }),
  );
  const signature = createHmac("sha256", Buffer.from(secret, "hex"))
    .update(`${header}.${payload}`)
    .digest("base64url");
  return `${header}.${payload}.${signature}`;
};

/** The few Ghost Admin API calls the integration makes, with a custom integration's key. */
export class GhostAdminClient {
  readonly #url: string;

  constructor(
    /** The Ghost admin URL, such as `https://example.ghost.io`. */
    adminUrl: string,
    readonly adminApiKey: string,
    readonly fetchImpl: Fetch = fetch,
  ) {
    this.#url = `${adminUrl.replace(/\/+$/, "")}/ghost/api/admin`;
    adminToken(adminApiKey);
  }

  async #request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const response = await this.fetchImpl(`${this.#url}${path}`, {
      method,
      headers: {
        authorization: `Ghost ${adminToken(this.adminApiKey)}`,
        "accept-version": "v6.0",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok)
      throw new GhostAdminError(
        `Ghost ${method} ${path} answered ${response.status}`,
        response.status,
      );
    return (await response.json()) as T;
  }

  /** A post or page with its HTML and tags, or null once it's deleted. */
  async getPost(resource: GhostResource, id: string): Promise<GhostPost | null> {
    try {
      const body = await this.#request<Record<string, GhostPost[]>>(
        "GET",
        `/${resource}/${encodeURIComponent(id)}/?formats=html&include=tags`,
      );
      return body[resource]?.[0] ?? null;
    } catch (error) {
      if (error instanceof GhostAdminError && error.status === 404) return null;
      throw error;
    }
  }

  /** Changes a post's status and tags; `updated_at` must be the one last read. */
  async updatePost(
    resource: GhostResource,
    post: Pick<GhostPost, "id" | "updated_at">,
    changes: Partial<Pick<GhostPost, "status" | "tags">>,
  ): Promise<GhostPost> {
    const body = await this.#request<Record<string, GhostPost[]>>(
      "PUT",
      `/${resource}/${encodeURIComponent(post.id)}/`,
      { [resource]: [{ ...changes, updated_at: post.updated_at }] },
    );
    return body[resource]![0]!;
  }

  async findMemberByEmail(email: string): Promise<GhostMember | null> {
    const filter = encodeURIComponent(`email:'${email.replace(/'/g, "\\'")}'`);
    const body = await this.#request<{ members: GhostMember[] }>(
      "GET",
      `/members/?filter=${filter}&limit=1`,
    );
    return body.members[0] ?? null;
  }

  /** Adds a webhook for this integration. */
  async createWebhook(webhook: {
    event: string;
    target_url: string;
    secret: string;
    name?: string;
  }) {
    return this.#request<{ webhooks: { id: string; event: string }[] }>("POST", "/webhooks/", {
      webhooks: [webhook],
    });
  }
}
