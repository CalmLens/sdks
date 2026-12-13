/** `fetch`, or a stand-in with its call signature (tests pass an in-memory Sanity). */
export type Fetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

/** A Sanity document as the Content Lake stores it. */
export interface SanityDocument {
  _id: string;
  _type: string;
  _rev?: string;
  _createdAt?: string;
  _updatedAt?: string;
  [field: string]: unknown;
}

export type Mutation =
  | { createIfNotExists: SanityDocument }
  | { createOrReplace: SanityDocument }
  | { delete: { id: string } };

export type DocumentAction = {
  actionType: "sanity.action.document.publish";
  publishedId: string;
  versionId: string;
  ifVersionRevisionId?: string;
};

export const API_VERSION = "v2025-02-19";

/** The few Sanity HTTP API calls the integration makes, with a token that can write the dataset. */
export class SanityApi {
  readonly #base: string;

  constructor(
    readonly projectId: string,
    readonly dataset: string,
    readonly token: string,
    readonly fetch: Fetch = globalThis.fetch,
  ) {
    this.#base = `https://${projectId}.api.sanity.io/${API_VERSION}/data`;
  }

  async #request(path: string, body?: unknown) {
    const response = await this.fetch(`${this.#base}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        authorization: `Bearer ${this.token}`,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok)
      throw new Error(`Sanity ${path.split("/")[1]} failed with ${response.status}`);
    return (await response.json()) as Record<string, unknown>;
  }

  /** The documents with these IDs, by ID; missing ones are left out. */
  async getDocuments(ids: string[]): Promise<Map<string, SanityDocument>> {
    if (ids.length === 0) return new Map();
    const path = `/doc/${this.dataset}/${ids.map(encodeURIComponent).join(",")}`;
    const { documents } = (await this.#request(path)) as { documents: SanityDocument[] | null };
    return new Map((documents ?? []).map((document) => [document._id, document]));
  }

  /** Applies mutations in one transaction. */
  async mutate(mutations: Mutation[]) {
    await this.#request(`/mutate/${this.dataset}`, { mutations });
  }

  /** Runs document actions, such as publishing a draft, in one transaction. */
  async actions(actions: DocumentAction[]) {
    await this.#request(`/actions/${this.dataset}`, { actions });
  }
}
