import { createMockApiKey, MockCalmLensServerClient } from "calmlens/testing";
import { type ModerationOptions, SanityModerator } from "../src/moderation.js";
import {
  type DocumentAction,
  type Fetch,
  type Mutation,
  SanityApi,
  type SanityDocument,
} from "../src/sanityApi.js";

export const PROJECT = "p1";
export const DATASET = "production";
export const TOKEN = "sk-write";

/** An in-memory Content Lake for one dataset: the doc, mutate and actions endpoints. */
export class FakeSanity {
  readonly documents = new Map<string, SanityDocument>();
  readonly writes: unknown[] = [];
  #revision = 0;

  put(document: SanityDocument) {
    const stored = { ...document, _rev: `r${++this.#revision}` };
    this.documents.set(document._id, stored);
    return stored;
  }

  #mutate(mutations: Mutation[]) {
    for (const mutation of mutations) {
      if ("createIfNotExists" in mutation) {
        if (!this.documents.has(mutation.createIfNotExists._id))
          this.put(mutation.createIfNotExists);
      } else if ("createOrReplace" in mutation) this.put(mutation.createOrReplace);
      else this.documents.delete(mutation.delete.id);
    }
  }

  #act(actions: DocumentAction[]) {
    for (const action of actions) {
      const draft = this.documents.get(action.versionId);
      if (!draft) return new Response("", { status: 409 });
      if (action.ifVersionRevisionId && action.ifVersionRevisionId !== draft._rev)
        return new Response("", { status: 409 });
      this.put({ ...draft, _id: action.publishedId });
      this.documents.delete(action.versionId);
    }
    return Response.json({ transactionId: "t" });
  }

  readonly fetch: Fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.host !== `${PROJECT}.api.sanity.io`) return new Response("", { status: 404 });
    if (new Headers(init?.headers).get("authorization") !== `Bearer ${TOKEN}`)
      return new Response("", { status: 401 });
    const [, version, data, endpoint, dataset, ids] = url.pathname.split("/");
    if (version !== "v2025-02-19" || data !== "data" || dataset !== DATASET)
      return new Response("", { status: 404 });
    if (endpoint === "doc" && init?.method === "GET") {
      const wanted = decodeURIComponent(ids ?? "").split(",");
      return Response.json({
        documents: wanted.flatMap((id) => this.documents.get(id) ?? []),
        omitted: wanted
          .filter((id) => !this.documents.has(id))
          .map((id) => ({ id, reason: "existence" })),
      });
    }
    const body = JSON.parse(String(init?.body));
    this.writes.push(body);
    if (endpoint === "mutate") {
      this.#mutate(body.mutations);
      return Response.json({ transactionId: "t" });
    }
    if (endpoint === "actions") return this.#act(body.actions);
    return new Response("", { status: 404 });
  };
}

/** Text, or a served image's bytes, with "forbidden" is blocked, "mature" age-restricted and "slow" pending. */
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
  const sanity = new FakeSanity();
  const client = createClient();
  const moderator = new SanityModerator(
    new SanityApi(PROJECT, DATASET, TOKEN, sanity.fetch),
    client,
    options,
    { info: () => {}, error: () => {} },
  );
  return { sanity, client, moderator };
};

/** The latest event in the mock's feed. */
export const latestEvent = async (client: MockCalmLensServerClient) => {
  let last: Awaited<ReturnType<typeof client.events.list>>["items"][number] | undefined;
  for await (const event of client.events.list({ since: 0 })) last = event;
  if (!last) throw new Error("no events");
  return last;
};

/** A post whose body is Portable Text. */
export const post = (
  id: string,
  title: string,
  body = "A quiet afternoon.",
  extra: Record<string, unknown> = {},
) => ({
  _id: id,
  _type: "post",
  title,
  slug: { _type: "slug", current: "forbidden-slug-is-not-read" },
  body: [
    {
      _type: "block",
      _key: "b1",
      style: "normal",
      markDefs: [],
      children: [{ _type: "span", _key: "s1", text: body, marks: [] }],
    },
  ],
  ...extra,
});
