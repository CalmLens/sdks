/** `fetch`, or a stand-in with its call signature (tests pass an in-memory Contentful). */
export type Fetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export type Kind = "entries" | "assets";

export interface Link {
  sys: { type: "Link"; linkType: string; id: string };
}

/** An entry or asset as the Content Management API returns it. */
export interface Entity {
  sys: {
    id: string;
    type: "Entry" | "Asset" | string;
    version: number;
    publishedVersion?: number;
    [field: string]: unknown;
  };
  /** Field values by field ID, then locale. */
  fields: Record<string, Record<string, unknown>>;
  metadata?: { tags?: Link[]; [field: string]: unknown };
}

export const kindOf = (entity: Pick<Entity, "sys">): Kind | null =>
  entity.sys.type === "Entry" ? "entries" : entity.sys.type === "Asset" ? "assets" : null;

/** Whether an entity is published: Contentful drops `publishedVersion` when it's unpublished. */
export const isPublished = (entity: Pick<Entity, "sys">) => !!entity.sys.publishedVersion;

const CONTENT_TYPE = "application/vnd.contentful.management.v1+json";

/** The few Content Management API calls the integration makes, for one space environment. */
export class ContentfulApi {
  readonly #base: string;

  constructor(
    readonly spaceId: string,
    readonly environmentId: string,
    readonly token: string,
    readonly fetch: Fetch = globalThis.fetch,
    baseUrl = "https://api.contentful.com",
  ) {
    this.#base = `${baseUrl}/spaces/${spaceId}/environments/${environmentId}`;
  }

  async #request(method: string, path: string, version?: number, body?: unknown) {
    const response = await this.fetch(`${this.#base}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.token}`,
        ...(version === undefined ? {} : { "x-contentful-version": String(version) }),
        ...(body === undefined ? {} : { "content-type": CONTENT_TYPE }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (response.status === 404) return null;
    if (!response.ok)
      throw new Error(`Contentful ${method} ${path} failed with ${response.status}`);
    return (await response.json()) as Entity;
  }

  /** The current (latest) version of an entry or asset, or null if it's gone. */
  get(kind: Kind, id: string) {
    return this.#request("GET", `/${kind}/${id}`);
  }

  /** Saves an entity's fields and metadata, as of its version. */
  async update(kind: Kind, entity: Entity) {
    const saved = await this.#request("PUT", `/${kind}/${entity.sys.id}`, entity.sys.version, {
      fields: entity.fields,
      metadata: entity.metadata,
    });
    if (!saved) throw new Error(`Contentful ${kind} ${entity.sys.id} is gone`);
    return saved;
  }

  async #publication(method: "PUT" | "DELETE", kind: Kind, entity: Entity) {
    const result = await this.#request(
      method,
      `/${kind}/${entity.sys.id}/published`,
      entity.sys.version,
    );
    if (!result) throw new Error(`Contentful ${kind} ${entity.sys.id} is gone`);
    return result;
  }

  publish(kind: Kind, entity: Entity) {
    return this.#publication("PUT", kind, entity);
  }

  unpublish(kind: Kind, entity: Entity) {
    return this.#publication("DELETE", kind, entity);
  }

  /** Creates a private tag unless it exists. */
  async ensureTag(id: string, name: string) {
    if (await this.#request("GET", `/tags/${id}`)) return;
    await this.#request("PUT", `/tags/${id}`, undefined, {
      name,
      sys: { id, visibility: "private" },
    });
  }
}
