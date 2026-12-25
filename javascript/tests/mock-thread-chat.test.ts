import { afterEach, describe, expect, it } from "bun:test";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import CalmLensAppClient from "../src/client/CalmLensAppClient";
import type { CalmLensAppClientOptions } from "../src/client/CalmLensTypes";
import { parseWebhookEvent } from "../src/client/CalmLensWebhooks";
import {
  createMockApiKey,
  createWebhookHeaders,
  MockCalmLensServerClient,
  type MockCalmLensServerClientOptions,
  mockDecision,
  toWebhookEventPayload,
} from "../src/testing";
import { createThreadChat, type ThreadChat, type ThreadChatOptions } from "../src/ui/chat/Thread";

const API = "https://api.calmlens.com/v1";
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 1, 2, 3]);

/** Covers "rude", refuses "vile" and holds nothing back otherwise. */
const moderate: NonNullable<MockCalmLensServerClientOptions["mockOptions"]>["moderate"] = ({
  asset,
  content,
}) => {
  if (content.text?.includes("rude")) return mockDecision("limited").flag("harassment", 0.9);
  if (content.text?.includes("vile") || asset.name === "vile.png")
    return mockDecision("blocked").flag("hate", 0.9);
  return "allowed";
};

const API_KEY = createMockApiKey();

const chats: ThreadChat[] = [];
afterEach(() => {
  for (const chat of chats.splice(0)) chat.destroy();
});

const until = async (condition: () => boolean) => {
  const deadline = Date.now() + 3000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error("Timed out");
    await Bun.sleep(1);
  }
};

const start = async (
  mockOptions: MockCalmLensServerClientOptions["mockOptions"] = {},
  members = ["ada", "ben"],
) => {
  const server = new MockCalmLensServerClient({
    apiKey: API_KEY,
    mockOptions: { moderate, ...mockOptions },
  });
  await server.projects.updateSettings({ settings: { discussions: { attachments: true } } });
  const thread = await server.threads.create({ key: "match-1", visibility: "private", members });
  const { projectId } = thread;
  const token = async (id: string) =>
    (await server.clientTokens.sign({ author: { id, name: id.toUpperCase() } })).token;
  const open = async (id: string, options: Partial<ThreadChatOptions> = {}) => {
    const chat = createThreadChat({
      projectId,
      thread: "match-1",
      getToken: () => token(id),
      live: false,
      fetch: (url, init) => server.fetchApi(url, init),
      createUploadClient: (upload: CalmLensAppClientOptions) =>
        new CalmLensAppClient({
          ...upload,
          fetch: server.fetchApi.bind(server) as typeof fetch,
          uploadFetch: server.fetchApi.bind(server) as typeof fetch,
        }),
      ...options,
    });
    chats.push(chat);
    await until(() => chat.getState().ready || chat.getState().error !== undefined);
    return chat;
  };
  /** Sends a message and waits for the server's answer. */
  const say = async (chat: ThreadChat, text: string, files: File[] = []) => {
    chat.send({ text, files });
    await until(() => chat.getState().items.at(-1)?.status !== "sending");
    return chat.getState().items.at(-1)!;
  };
  /** A member's own request, with their session. */
  const session = async (id: string) => {
    const signIn = await server.fetchApi(`${API}/discussions/${projectId}/sessions/sso`, {
      method: "POST",
      body: JSON.stringify({ token: await token(id) }),
    });
    const { session: bearer } = (await signIn.json()) as { session: string };
    return async (method: string, path: string, body?: unknown) => {
      const response = await server.fetchApi(`${API}/discussions/${projectId}/${path}`, {
        method,
        headers: { authorization: `Bearer ${bearer}` },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
      return { status: response.status, body: (await response.json()) as any };
    };
  };
  const events = async (prefix: string) =>
    (await server.events.list()).items.filter(({ type }) => type.startsWith(prefix));
  return { server, thread, projectId, token, open, say, session, events };
};

const shown = (chat: ThreadChat) =>
  chat.getState().items.map(({ mine, text, status, covered }) => ({ mine, text, status, covered }));

describe("a private thread against the mock", () => {
  it("carries messages between two members, and lists them in the server API", async () => {
    const { server, thread, open, say } = await start();
    const [ada, ben] = [await open("ada"), await open("ben")];
    const sent = await say(ada, "hello");
    expect(sent.status).toBe("sent");
    await ben.reload();
    await say(ben, "hi yourself");
    await ada.reload();
    expect(shown(ada)).toMatchObject([
      { mine: true, text: "hello", status: "sent" },
      { mine: false, text: "hi yourself", status: "sent" },
    ]);
    const { items } = await server.posts.list({ threadId: thread.id });
    expect(items.map(({ body, author, status }) => [body, author.name, status])).toEqual([
      ["hi yourself", "BEN", "published"],
      ["hello", "ADA", "published"],
    ]);
    const asset = await server.assets.retrieve({ assetId: items[0]!.assetId! });
    expect(asset).toMatchObject({
      authorId: "ben",
      externalId: `${items[0]!.id}-v1`,
      context: { items: [{ assetId: items[1]!.assetId }] },
    });
  });

  it("covers a limited message until the other member opens it", async () => {
    const { open, say } = await start();
    const [ada, ben] = [await open("ada"), await open("ben")];
    expect(await say(ada, "rude words")).toMatchObject({ status: "sent", text: "rude words" });
    await ben.reload();
    const [covered] = ben.getState().items;
    expect(covered).toMatchObject({ covered: true, post: { coveredCategories: ["harassment"] } });
    expect(covered!.post!.body).toBeNull();
    expect((await ben.reveal(covered!)).text).toBe("rude words");
  });

  it("opens an age-restricted message only between confirmed adults", async () => {
    const { server, open, say, session, token } = await start({ moderate: () => "age-restricted" });
    const adult = async (id: string) =>
      (await server.clientTokens.sign({ author: { id, name: id, ageConfirmed: true } })).token;
    const ada = await open("ada", { getToken: () => adult("ada") });
    const { id } = await say(ada, "for adults");
    expect(ada.getState().items[0]).toMatchObject({ status: "sent", text: "for adults" });
    const minor = await session("ben");
    const [listed] = (await minor("GET", "posts?thread=match-1")).body.posts;
    expect(listed).toMatchObject({ id, covered: true, ageRestricted: true, body: null });
    expect((await minor("GET", `posts/${id}`)).body.code).toBe("viewer/age-confirmation-required");
    // Ben confirms their age after signing in: opening the message signs them in again.
    let confirmed = false;
    const ben = await open("ben", { getToken: () => (confirmed ? adult("ben") : token("ben")) });
    confirmed = true;
    expect((await ben.reveal(ben.getState().items[0]!)).text).toBe("for adults");
    // Without a confirmed age, the same decision removes the author's message.
    const refused = await minor("POST", "posts", { thread: { key: "match-1" }, body: "me too" });
    expect(refused.body.status).toBe("removed");
  });

  it("shows a refused message only to its author, with why", async () => {
    const { open, say } = await start();
    const [ada, ben] = [await open("ada"), await open("ben")];
    expect(await say(ada, "vile words")).toMatchObject({
      status: "refused",
      text: "vile words",
      post: { removedCategories: ["hate"] },
    });
    await ben.reload();
    expect(ben.getState().items).toEqual([]);
  });

  it("holds a watched author's message until a reviewer allows it", async () => {
    const { server, open, say, events } = await start();
    const [ada, ben] = [await open("ada"), await open("ben")];
    await server.authors.update({ authorId: "ada", status: "watched" });
    const held = await say(ada, "hello");
    expect(held.status).toBe("held");
    await ben.reload();
    expect(ben.getState().items).toEqual([]);
    const { assetId } = await server.posts.retrieve({ postId: held.id });
    const asset = await server.assets.retrieve({ assetId: assetId! });
    expect(asset.classification.moderation.pendingReview?.reason).toBe("held");
    await server.decide(assetId!, "allowed");
    await ben.reload();
    expect(shown(ben)).toMatchObject([{ text: "hello", status: "sent" }]);
    expect((await events("post.")).map(({ type }) => type)).toEqual([
      "post.created",
      "post.published",
    ]);
  });

  it("sends a picture, which the other member sees once it's decided", async () => {
    const { server, open, say, events } = await start({ completeProcessing: true });
    const [ada, ben] = [await open("ada"), await open("ben")];
    const picture = new File([PNG], "beach.png", { type: "image/png" });
    expect((await say(ada, "look", [picture])).status).toBe("held");
    await ben.reload();
    const [item] = ben.getState().items;
    expect(item).toMatchObject({ text: "look", attachments: [{ type: "image" }] });
    const image = await server.fetchCdn(item!.attachments![0]!.url);
    expect(new Uint8Array(await image.arrayBuffer())).toEqual(PNG);
    expect((await events("post.")).map(({ type }) => type)).toEqual([
      "post.created",
      "post.published",
    ]);

    const refused = new File([PNG], "vile.png", { type: "image/png" });
    await say(ada, "", [refused]);
    await Promise.all([ada.reload(), ben.reload()]);
    expect(ada.getState().items.at(-1)!.status).toBe("refused");
    expect(ben.getState().items).toHaveLength(1);
  });

  it("sends a voice note, which the other member can play", async () => {
    const { server, open, say } = await start({ completeProcessing: true });
    const [ada, ben] = [await open("ada"), await open("ben")];
    await say(ada, "", [new File([PNG], "note.m4a", { type: "audio/mp4" })]);
    await ben.reload();
    const [attachment] = ben.getState().items[0]!.attachments!;
    expect(attachment!.type).toBe("audio");
    expect((await server.fetchCdn(attachment!.url)).status).toBe(200);
  });

  it("uploads attachments only with their tokens, each once, for their author's post", async () => {
    const { server, session, projectId } = await start({ completeProcessing: true });
    const [ada, ben] = [await session("ada"), await session("ben")];
    const thread = { key: "match-1" };
    const started = (await ada("POST", "post-attachments", { thread })).body;
    const upload = (token: string, type: string) =>
      new CalmLensAppClient({
        uploaderId: started.uploaderId,
        projectId,
        token,
        fetch: server.fetchApi.bind(server) as typeof fetch,
        uploadFetch: server.fetchApi.bind(server) as typeof fetch,
      }).assets.create({ content: new File([PNG], "note", { type }) });
    const [first, second] = started.tokens;
    await upload(first, "audio/mp4");
    await expect(upload(first, "audio/mp4")).rejects.toMatchObject({ code: "client-token/used" });
    await expect(upload(second, "text/plain")).rejects.toMatchObject({
      code: "upload/unsupported-type",
    });
    // Only the reader who started them can post them.
    const body = { thread, bundleId: started.bundleId };
    expect((await ben("POST", "posts", body)).body.code).toBe("post-attachments/not-found");
    const posted = await ada("POST", "posts", body);
    expect(posted).toMatchObject({ status: 201, body: { status: "pending" } });
    expect((await ada("POST", "posts", body)).body.code).toBe("bundle/closed");
    const [post] = (await ben("GET", "posts?thread=match-1")).body.posts;
    expect(post).toMatchObject({ id: posted.body.id, attachments: [{ type: "audio" }] });
    expect((await server.fetchCdn(post.attachments[0].url)).status).toBe(200);
  });

  it("keeps outsiders and the signed-out out", async () => {
    const { server, open, say, session, projectId } = await start();
    const { id } = await say(await open("ada"), "between us");
    expect((await open("eve")).getState()).toMatchObject({
      ready: false,
      error: { code: "thread/not-found" },
    });
    const eve = await session("eve");
    const posting = await eve("POST", "posts", { thread: { key: "match-1" }, body: "hi" });
    expect(posting.body.code).toBe("thread/not-found");
    expect((await eve("GET", `posts/${id}`)).body.code).toBe("post/not-found");
    expect((await eve("POST", `posts/${id}/reports`, {})).body.code).toBe("post/not-found");
    const list = `${API}/discussions/${projectId}/posts?thread=match-1`;
    expect((await server.fetchApi(list)).status).toBe(404);
    const forged = await server.fetchApi(list, { headers: { authorization: "Bearer clas_x" } });
    expect(await forged.json()).toMatchObject({ code: "author/session-invalid" });
  });

  it("signs in only with a token this project's key signed", async () => {
    const { server, projectId, token } = await start();
    const otherKey = new MockCalmLensServerClient({ apiKey: "clsk_another" });
    const { token: foreign } = await otherKey.clientTokens.sign({ author: { id: "a", name: "A" } });
    const signIn = async (value: string) => {
      const response = await server.fetchApi(`${API}/discussions/${projectId}/sessions/sso`, {
        method: "POST",
        body: JSON.stringify({ token: value }),
      });
      return (await response.json()) as { code?: string; author?: { authorId: string } };
    };
    const good = await token("ada");
    expect((await signIn(good)).author?.authorId).toBe("ada");
    const tampered = good.slice(0, -4) + (good.endsWith("AAAA") ? "BBBB" : "AAAA");
    expect((await signIn(tampered)).code).toBe("client-token/invalid");
    expect((await signIn(foreign)).code).toBe("client-token/invalid");
  });

  it("refuses posts in a closed thread and from a banned author", async () => {
    const { server, thread, open, say, session } = await start();
    const chat = await open("ada");
    await say(chat, "hello");
    const ada = await session("ada");
    const post = () => ada("POST", "posts", { thread: { key: "match-1" }, body: "again" });
    await server.threads.update({ threadId: thread.id, status: "closed" });
    expect((await post()).body.code).toBe("thread/closed");
    await server.threads.update({ threadId: thread.id, status: "open" });
    await server.authors.update({ authorId: "ada", status: "banned" });
    expect((await post()).body).toMatchObject({
      code: "author/restricted",
      details: { status: "banned", until: null },
    });
    await chat.reload();
    expect(chat.getState()).toMatchObject({ disabled: true, restriction: { status: "banned" } });
  });

  it("asks for a review of a reported message, and follows the server's decision", async () => {
    const { server, open, say, events } = await start();
    const [ada, ben] = [await open("ada"), await open("ben")];
    const { id } = await say(ada, "hello");
    await ben.reload();
    await ben.report(ben.getState().items[0]!, "spam");
    const { assetId } = await server.posts.retrieve({ postId: id });
    const [reported] = await events("asset.reported");
    expect(reported).toMatchObject({
      resource: { id: assetId },
      actor: { type: "system" },
      facts: expect.arrayContaining([
        { key: "note", value: "spam" },
        { key: "reporter-id", value: "ben" },
      ]),
    });
    const decided = await server.posts.decide({
      postId: id,
      decision: "blocked",
      reason: "off-topic",
      note: "Advert",
    });
    expect(decided).toMatchObject({ status: "removed", removedBy: "moderator" });
    expect(decided.removal).toMatchObject({ reason: "off-topic", note: "Advert" });
    const asset = await server.assets.retrieve({ assetId: assetId! });
    expect(asset.classification.moderation).toMatchObject({
      decision: "blocked",
      pendingReview: null,
    });
    await ben.reload();
    expect(ben.getState().items).toEqual([]);
    expect((await events("post.removed"))[0]!.actor.type).toBe("api-key");
  });

  it("deletes only a reader's own message", async () => {
    const { server, open, say, session } = await start();
    const ada = await open("ada");
    const item = await say(ada, "hello");
    const ben = await session("ben");
    expect((await ben("DELETE", `posts/${item.id}`)).body.code).toBe("post/not-own");
    await ada.remove(item);
    expect(await server.posts.retrieve({ postId: item.id })).toMatchObject({
      status: "deleted",
      body: "",
    });
    expect((await ben("GET", "posts?thread=match-1")).body.posts).toEqual([]);
  });

  it("delivers a message's webhook, signed", async () => {
    const { thread, open, say, events } = await start();
    const { id } = await say(await open("ada"), "hello");
    const [created] = await events("post.");
    const body = JSON.stringify(toWebhookEventPayload(created!));
    const secret = "whsec_mock";
    const headers = await createWebhookHeaders({ payload: body, secret, deliveryId: "delivery-1" });
    const received = await parseWebhookEvent({
      payload: body,
      secret,
      signature: headers["x-calmlens-signature"]!,
      timestamp: headers["x-calmlens-timestamp"]!,
    });
    expect(received).toMatchObject({ type: "post.created", resource: { kind: "post", id } });
    const facts = Object.fromEntries((received.facts ?? []).map(({ key, value }) => [key, value]));
    expect(facts).toEqual({
      "thread-namespace": "default",
      "thread-id": thread.id,
      "thread-key": "match-1",
      "post-id": id,
      "author-id": "ada",
      "post-count": 1,
      "post-count-sequence": 1,
      "parent-id": null,
      status: "published",
      "attachment-count": 0,
    });
  });

  it("pages an imported conversation 50 at a time, and keeps it private", async () => {
    const { server, open, session, thread } = await start();
    const result = await server.discussions.import({
      posts: Array.from({ length: 60 }, (_, index) => ({
        id: `old-${index}`,
        thread: { key: "match-1" },
        author: { id: index % 2 ? "ada" : "ben", name: "Imported" },
        body: `message ${index}`,
        createdAt: 1_700_000_000_000 + Math.floor(index / 3) * 1000,
      })),
    });
    expect(result).toMatchObject({ imported: 60, failed: [] });
    expect(await server.threads.retrieve({ threadId: thread.id })).toMatchObject({
      visibility: "private",
      members: ["ada", "ben"],
      postCount: 60,
    });
    const chat = await open("ada");
    expect(chat.getState().items).toHaveLength(50);
    expect(chat.getState().hasOlder).toBe(true);
    await chat.loadOlder();
    expect(new Set(chat.getState().items.map(({ text }) => text)).size).toBe(60);
    expect(chat.getState().hasOlder).toBe(false);
    const eve = await session("eve");
    expect((await eve("GET", "posts?thread=match-1")).body.code).toBe("thread/not-found");
  });

  it("erases a member: their sessions, membership, words and uploads", async () => {
    const { server, thread, open, say, session } = await start();
    const { id } = await say(await open("ada"), "hello");
    const { assetId } = await server.posts.retrieve({ postId: id });
    const ada = await session("ada");
    await server.authors.delete({ authorId: "ada" });
    expect((await ada("GET", "posts?thread=match-1")).body.code).toBe("author/session-invalid");
    expect((await server.threads.retrieve({ threadId: thread.id })).members).toEqual(["ben"]);
    expect(await server.posts.retrieve({ postId: id })).toMatchObject({
      status: "deleted",
      body: "",
    });
    expect(await server.assets.retrieve({ assetId: assetId! })).toMatchObject({
      authorId: null,
      content: { status: "removed" },
    });
  });

  it("deletes a thread with its posts and their uploads", async () => {
    const { server, thread, open, say } = await start({ completeProcessing: true });
    const ada = await open("ada");
    await say(ada, "hello");
    const { id } = await say(ada, "look", [new File([PNG], "a.png", { type: "image/png" })]);
    const { assetId, attachments } = await server.posts.retrieve({ postId: id });
    const remove = async () =>
      (
        await server.fetchApi(`${API}/threads/${thread.id}`, {
          method: "DELETE",
          headers: { "x-api-key": API_KEY },
        })
      ).json();
    expect(await remove()).toEqual({});
    const missing = { code: "thread/not-found" };
    expect(await remove()).toMatchObject(missing);
    await expect(server.threads.retrieve({ threadId: thread.id })).rejects.toMatchObject(missing);
    expect((await server.posts.list({ threadId: thread.id })).items).toEqual([]);
    for (const gone of [assetId!, attachments[0]!.assetId])
      await expect(server.assets.retrieve({ assetId: gone })).rejects.toMatchObject({
        code: "asset/not-found",
      });
    expect((await server.assets.list()).items).toEqual([]);
  });

  it("works through an HTTP server from another origin, whose live path isn't served", async () => {
    const { server, open, say } = await start();
    const http = createServer(async (request, response) => {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk as Buffer);
      const answer = await server.fetchApi(request.url!, {
        method: request.method,
        headers: request.headers as Record<string, string>,
        ...(chunks.length && { body: Buffer.concat(chunks) }),
      });
      response.writeHead(answer.status, Object.fromEntries(answer.headers));
      response.end(Buffer.from(await answer.arrayBuffer()));
    });
    await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
    try {
      const baseUrl = `http://127.0.0.1:${(http.address() as AddressInfo).port}/v1`;
      const preflight = await fetch(`${baseUrl}/discussions/project-1/posts`, {
        method: "OPTIONS",
        headers: {
          origin: "http://localhost:8081",
          "access-control-request-method": "POST",
          "access-control-request-headers": "authorization,content-type",
        },
      });
      expect(preflight.status).toBe(204);
      expect(preflight.headers.get("access-control-allow-origin")).toBe("http://localhost:8081");
      expect(preflight.headers.get("access-control-allow-headers")).toBe(
        "authorization,content-type",
      );
      const errors: unknown[] = [];
      const sockets: string[] = [];
      class CountedSocket extends WebSocket {
        constructor(url: string | URL, protocols?: string | string[]) {
          super(url, protocols);
          sockets.push(String(url));
        }
      }
      const chat = await open("ada", {
        baseUrl,
        live: true,
        fetch: undefined,
        WebSocket: CountedSocket as unknown as typeof WebSocket,
        onError: (error) => errors.push(error),
      });
      expect((await say(chat, "over HTTP")).status).toBe("sent");
      await Bun.sleep(300);
      await chat.reload();
      expect(shown(chat)).toMatchObject([{ text: "over HTTP", status: "sent" }]);
      expect(errors).toEqual([]);
      expect(sockets).toHaveLength(1);
    } finally {
      http.closeAllConnections();
      http.close();
    }
  });
});
