import { createMockApiKey, MockCalmLensServerClient } from "calmlens/testing";
import { ContentfulApi, type Entity, type Fetch, type Kind } from "../src/contentfulApi.js";
import { ContentfulModerator, type ModerationOptions } from "../src/moderation.js";

export const SPACE = "space1";
export const ENVIRONMENT = "master";
export const TOKEN = "CFPAT-test";

/** An in-memory Content Management API for one environment, with Contentful's version checks. */
export class FakeContentful {
  readonly entities = new Map<string, Entity>();
  readonly tags = new Map<string, unknown>();
  readonly writes: string[] = [];

  #key = (kind: Kind, id: string) => `${kind}/${id}`;

  /** Adds a published entry or asset. */
  add(kind: Kind, id: string, fields: Entity["fields"]) {
    const entity: Entity = {
      sys: { id, type: kind === "entries" ? "Entry" : "Asset", version: 2, publishedVersion: 1 },
      fields,
      metadata: { tags: [] },
    };
    this.entities.set(this.#key(kind, id), entity);
    return entity;
  }

  get(kind: Kind, id: string) {
    return this.entities.get(this.#key(kind, id));
  }

  /** An editor's change to the fields, as the web app saves it. */
  edit(kind: Kind, id: string, fields: Entity["fields"]) {
    const entity = this.get(kind, id)!;
    entity.fields = fields;
    entity.sys.version++;
  }

  readonly fetch: Fetch = async (input, init) => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    if (headers.get("authorization") !== `Bearer ${TOKEN}`)
      return new Response("", { status: 401 });
    const prefix = `/spaces/${SPACE}/environments/${ENVIRONMENT}/`;
    if (url.origin !== "https://api.contentful.com" || !url.pathname.startsWith(prefix))
      return new Response("", { status: 404 });
    const [kind, id, published] = url.pathname.slice(prefix.length).split("/") as [
      string,
      string,
      string?,
    ];
    const method = init?.method ?? "GET";
    if (method !== "GET")
      this.writes.push(`${method} ${kind}/${id}${published ? "/published" : ""}`);
    if (kind === "tags") {
      if (method === "PUT") this.tags.set(id, JSON.parse(String(init?.body)));
      return this.tags.has(id)
        ? Response.json(this.tags.get(id))
        : new Response("", { status: 404 });
    }
    const entity = this.get(kind as Kind, id);
    if (!entity) return new Response("", { status: 404 });
    if (method === "GET") return Response.json(entity);
    if (Number(headers.get("x-contentful-version")) !== entity.sys.version)
      return new Response("", { status: 409 });
    if (published && method === "DELETE") {
      if (!entity.sys.publishedVersion) return new Response("", { status: 400 });
      delete entity.sys.publishedVersion;
      entity.sys.version++;
    } else if (published && method === "PUT") {
      entity.sys.publishedVersion = entity.sys.version;
      entity.sys.version++;
    } else if (method === "PUT") {
      if (headers.get("content-type") !== "application/vnd.contentful.management.v1+json")
        return new Response("", { status: 415 });
      const body = JSON.parse(String(init?.body)) as Pick<Entity, "fields" | "metadata">;
      for (const tag of body.metadata?.tags ?? [])
        if (!this.tags.has(tag.sys.id)) return new Response("", { status: 422 });
      entity.fields = body.fields;
      entity.metadata = body.metadata;
      entity.sys.version++;
    } else return new Response("", { status: 405 });
    return Response.json(entity);
  };
}

/** Text, or a served file's bytes, with "forbidden" is blocked, "mature" age-restricted and "slow" pending. */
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
  const contentful = new FakeContentful();
  const client = createClient();
  const api = new ContentfulApi(SPACE, ENVIRONMENT, TOKEN, contentful.fetch);
  const moderator = new ContentfulModerator(api, client, options, {
    info: () => {},
    error: () => {},
  });
  return { contentful, client, api, moderator };
};

/** The latest event in the mock's feed. */
export const latestEvent = async (client: MockCalmLensServerClient) => {
  let last: Awaited<ReturnType<typeof client.events.list>>["items"][number] | undefined;
  for await (const event of client.events.list({ since: 0 })) last = event;
  if (!last) throw new Error("no events");
  return last;
};

/** Localized fields with a title and a Rich Text body. */
export const articleFields = (title: string, body = "A quiet afternoon."): Entity["fields"] => ({
  title: { "en-US": title },
  body: {
    "en-US": {
      nodeType: "document",
      data: {},
      content: [
        {
          nodeType: "paragraph",
          data: {},
          content: [{ nodeType: "text", value: body, marks: [], data: {} }],
        },
      ],
    },
  },
});

export const IMAGE_URL = "https://images.ctfassets.net/space1/abc/photo.png";

export const imageFields = (title = "Photo"): Entity["fields"] => ({
  title: { "en-US": title },
  file: {
    "en-US": {
      url: "//images.ctfassets.net/space1/abc/photo.png",
      fileName: "photo.png",
      contentType: "image/png",
    },
  },
});
