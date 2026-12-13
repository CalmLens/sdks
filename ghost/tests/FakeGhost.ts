import { createHmac } from "node:crypto";
import { createMockApiKey, MockCalmLensServerClient } from "calmlens/testing";
import type { Fetch, GhostPost, GhostResource } from "../src/ghostAdmin.js";
import { GhostAdminClient } from "../src/ghostAdmin.js";
import { GhostModerator, type ModerationOptions } from "../src/moderation.js";

export const ADMIN_API_KEY = `6401a2b3c4d5e6f7a8b9c0d1:${"ab".repeat(32)}`;
export const ADMIN_URL = "https://ghost.test";

/** An in-memory Ghost Admin API for posts, pages and members, checking each request's token. */
export class FakeGhost {
  readonly posts = new Map<string, GhostPost & { resource: GhostResource }>();
  readonly members = [{ id: "m1", uuid: "9b0e-uuid", email: "ada@example.com", name: "Ada" }];
  readonly updates: { resource: string; id: string; changes: Record<string, unknown> }[] = [];
  readonly webhooks: Record<string, unknown>[] = [];
  #clock = 0;

  add(resource: GhostResource, post: Partial<GhostPost> & { id: string }) {
    const stored = { status: "published", updated_at: this.#stamp(), tags: [], ...post, resource };
    this.posts.set(post.id, stored);
    return stored;
  }

  #stamp() {
    return new Date(Date.UTC(2026, 0, 1) + ++this.#clock * 1000).toISOString();
  }

  readonly fetch: Fetch = async (input, init) => {
    const url = new URL(String(input));
    const auth = new Headers(init?.headers).get("authorization") ?? "";
    if (!verifyAdminToken(auth.replace(/^Ghost /, ""))) return new Response("", { status: 401 });
    const path = url.pathname.replace("/ghost/api/admin", "");
    const match = /^\/(posts|pages)\/([^/]+)\/$/.exec(path);
    if (match) {
      const [, resource, id] = match as unknown as [string, GhostResource, string];
      const post = this.posts.get(id);
      if (!post || post.resource !== resource) return new Response("", { status: 404 });
      if (init?.method === "PUT") {
        const [changes] = JSON.parse(String(init.body))[resource] as Record<string, unknown>[];
        if (changes!.updated_at !== post.updated_at) return new Response("", { status: 409 });
        this.updates.push({ resource, id, changes: changes! });
        const tags = (changes!.tags as { name: string }[] | undefined)?.map((tag) => ({
          name: tag.name,
        }));
        Object.assign(post, changes, { updated_at: this.#stamp() }, tags ? { tags } : {});
      }
      return Response.json({ [resource]: [post] });
    }
    if (path === "/members/") {
      const email = /email:'([^']+)'/.exec(url.searchParams.get("filter") ?? "")?.[1];
      return Response.json({ members: this.members.filter((member) => member.email === email) });
    }
    if (path === "/webhooks/" && init?.method === "POST") {
      this.webhooks.push(...JSON.parse(String(init.body)).webhooks);
      return Response.json({ webhooks: [{ id: "w", event: "e" }] });
    }
    return new Response("", { status: 404 });
  };
}

/** Whether a token is an Admin API JWT signed with ADMIN_API_KEY's secret, as Ghost checks it. */
const verifyAdminToken = (token: string) => {
  const [header, payload, signature] = token.split(".");
  const [id, secret] = ADMIN_API_KEY.split(":") as [string, string];
  const expected = createHmac("sha256", Buffer.from(secret, "hex"))
    .update(`${header}.${payload}`)
    .digest("base64url");
  const { kid } = JSON.parse(Buffer.from(header!, "base64url").toString());
  const { aud, exp, iat } = JSON.parse(Buffer.from(payload!, "base64url").toString());
  return signature === expected && kid === id && aud === "/admin/" && exp - iat <= 300;
};

/** Text, or a served image's bytes, with "forbidden" is blocked and with "slow" stays pending. */
export const createClient = () =>
  new MockCalmLensServerClient({
    apiKey: createMockApiKey(),
    projectId: "proj_abc",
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
  const ghost = new FakeGhost();
  const client = createClient();
  const moderator = new GhostModerator(
    new GhostAdminClient(ADMIN_URL, ADMIN_API_KEY, ghost.fetch),
    client,
    options,
    {
      info: () => {},
      error: () => {},
    },
  );
  return { ghost, client, moderator };
};

/** The asset of the latest event in the mock's feed. */
export const latestEvent = async (client: MockCalmLensServerClient) => {
  let last: Awaited<ReturnType<typeof client.events.list>>["items"][number] | undefined;
  for await (const event of client.events.list({ since: 0 })) last = event;
  if (!last) throw new Error("no events");
  return last;
};
