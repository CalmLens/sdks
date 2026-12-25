import { afterEach, describe, expect, it, jest } from "bun:test";
import { createThreadChat, type ThreadChat, type ThreadChatOptions } from "../src/ui/chat/Thread";
import type { WidgetPost } from "../src/ui/comments/Api";
import { subscribeToComments } from "../src/ui/comments/Live";

const PROJECT = "proj_1";
const POSTS = `/v1/discussions/${PROJECT}/posts`;

class FakeSocket extends EventTarget {
  static all: FakeSocket[] = [];
  readyState = 1;
  constructor(
    readonly url: string,
    readonly protocols?: string[],
  ) {
    super();
    FakeSocket.all.push(this);
  }
  send() {}
  close() {
    this.readyState = 3;
  }
  receive(message: unknown) {
    this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(message) }));
  }
  end(code: number) {
    this.readyState = 3;
    this.dispatchEvent(new CloseEvent("close", { code }));
  }
}

interface Call {
  method: string;
  path: string;
  body?: any;
  session?: string;
}

let nextPost = 0;
const post = (more: Partial<WidgetPost> = {}): WidgetPost => {
  nextPost += 1;
  return {
    id: `post_${String(nextPost).padStart(4, "0")}`,
    parentId: null,
    depth: 0,
    author: { authorId: "ben", name: "Ben", avatarUrl: null },
    body: `message ${nextPost}`,
    title: null,
    rating: null,
    verified: false,
    attachments: [],
    status: "published",
    featured: false,
    likes: 0,
    liked: false,
    own: false,
    replyCount: 0,
    createdAt: nextPost * 1000,
    editedAt: null,
    ...more,
  };
};
const own = (more: Partial<WidgetPost> = {}) =>
  post({ own: true, author: { authorId: "ada", name: "Ada", avatarUrl: null }, ...more });

const page = (posts: WidgetPost[], more: Record<string, unknown> = {}, thread = {}) => ({
  thread: { threadId: "thr_1", status: "open", visibility: "private", ...thread },
  posts: [...posts].reverse(),
  nextCursor: null,
  viewerReview: null,
  restriction: null,
  ...more,
});

type Answer = { status?: number; body?: unknown } | Promise<{ status?: number; body?: unknown }>;

let chats: ThreadChat[] = [];
afterEach(() => {
  for (const chat of chats) chat.destroy();
  chats = [];
  FakeSocket.all = [];
});

const open = (
  answer: (call: Call, calls: Call[]) => Answer | undefined,
  options: Partial<ThreadChatOptions> = {},
) => {
  const calls: Call[] = [];
  let session = 0;
  const chat = createThreadChat({
    projectId: PROJECT,
    thread: "chat-1",
    getToken: () => "clct_ada",
    baseUrl: "https://api.test/v1",
    WebSocket: FakeSocket as unknown as typeof WebSocket,
    fetch: async (url, init) => {
      const { pathname, search } = new URL(url);
      const call: Call = {
        method: init.method ?? "GET",
        path: pathname + search,
        body: init.body ? JSON.parse(String(init.body)) : undefined,
        session: (init.headers as Record<string, string>).authorization?.replace("Bearer ", ""),
      };
      calls.push(call);
      const given = await answer(call, calls);
      if (given) return Response.json(given.body ?? {}, { status: given.status ?? 200 });
      if (pathname.endsWith("/sessions/sso")) {
        session += 1;
        return Response.json({
          session: `clas_${session}`,
          expiresAt: Date.now() + 3_600_000,
          author: { authorId: "ada", name: "Ada" },
        });
      }
      return Response.json({ code: "test/unexpected", message: call.path }, { status: 500 });
    },
    ...options,
  });
  chats.push(chat);
  const until = async (condition: () => boolean) => {
    const deadline = Date.now() + 2000;
    while (!condition()) {
      if (Date.now() > deadline) throw new Error(JSON.stringify(chat.getState()));
      await Bun.sleep(1);
    }
  };
  const shown = () => chat.getState().items.map(({ text, status }) => [text, status]);
  return { chat, calls, until, shown, ready: () => until(() => chat.getState().ready) };
};

const isList = ({ method, path }: Call) => method === "GET" && path.startsWith(`${POSTS}?`);
const refusal = (status: number, code: string) => ({ status, body: { code, message: code } });

describe("createThreadChat", () => {
  it("signs in, then lists the conversation oldest first and pages back", async () => {
    const [first, second, third] = [
      post(),
      own(),
      post({ status: "limited", covered: true, body: null }),
    ];
    const { chat, calls, ready } = open((call) => {
      if (!isList(call)) return undefined;
      return {
        body: call.path.includes("cursor=older")
          ? page([first])
          : page([second, third], { nextCursor: "older" }),
      };
    });
    await ready();
    expect(calls.map(({ path, session }) => [path.split("?")[0], session])).toEqual([
      [`/v1/discussions/${PROJECT}/sessions/sso`, undefined],
      [POSTS, "clas_1"],
    ]);
    expect(chat.getState()).toMatchObject({
      hasOlder: true,
      disabled: false,
      items: [
        { id: second.id, mine: true, status: "sent" },
        { id: third.id, mine: false, status: "sent", covered: true },
      ],
    });
    await chat.loadOlder();
    expect(chat.getState().items.map(({ id }) => id)).toEqual([first.id, second.id, third.id]);
    expect(chat.getState().hasOlder).toBe(false);
  });

  it("shows each message at once and sends them in order, only to the private thread", async () => {
    const { promise, resolve } = Promise.withResolvers<void>();
    const { chat, calls, ready, shown, until } = open((call) => {
      if (isList(call)) return { body: page([]) };
      if (call.method !== "POST" || call.path !== POSTS) return undefined;
      return promise.then(() => ({
        status: 201,
        body: own({
          body: call.body.body,
          status: call.body.body === "rude" ? "removed" : "published",
        }),
      }));
    });
    await ready();
    chat.send({ text: " hello " });
    chat.send({ text: "rude" });
    chat.send({ text: "   " });
    expect(shown()).toEqual([
      ["hello", "sending"],
      ["rude", "sending"],
    ]);
    await Bun.sleep(5);
    const sent = () => calls.filter(({ method, path }) => method === "POST" && path === POSTS);
    expect(sent().map(({ body }) => body)).toEqual([
      { thread: { key: "chat-1", visibility: "private" }, body: "hello" },
    ]);
    resolve();
    await until(() => shown().every(([, status]) => status !== "sending"));
    expect(shown()).toEqual([
      ["hello", "sent"],
      ["rude", "refused"],
    ]);
    expect(sent()).toHaveLength(2);
  });

  it("keeps a message that failed, to send again", async () => {
    const errors: unknown[] = [];
    let limited = true;
    const { chat, ready, shown, until } = open(
      (call) => {
        if (isList(call)) return { body: page([]) };
        if (call.path !== POSTS) return undefined;
        return limited
          ? refusal(429, "post/rate-limited")
          : { status: 201, body: own({ body: call.body.body }) };
      },
      { onError: (error) => errors.push(error) },
    );
    await ready();
    chat.send({ text: "hello" });
    await until(() => shown()[0]?.[1] === "failed");
    expect(errors).toEqual([expect.objectContaining({ code: "post/rate-limited" })]);
    limited = false;
    chat.retry(chat.getState().items[0]!);
    await until(() => shown()[0]?.[1] === "sent");
    expect(shown()).toEqual([["hello", "sent"]]);
  });

  it("follows live messages with the reader's session, without repeating their own", async () => {
    const { promise, resolve } = Promise.withResolvers<void>();
    const mine = own({ body: "hello" });
    const { chat, ready, shown, until } = open((call) => {
      if (isList(call)) return { body: page([]) };
      if (call.path !== POSTS) return undefined;
      return promise.then(() => ({ status: 201, body: mine }));
    });
    await ready();
    const [socket] = FakeSocket.all;
    expect(socket!.protocols).toEqual(["calmlens-session", "clas_1"]);
    chat.send({ text: "hello" });
    // The live connection can be quicker than the answer.
    socket!.receive({ type: "post", post: mine });
    expect(shown()).toEqual([["hello", "sending"]]);
    resolve();
    await until(() => shown()[0]?.[1] === "sent");
    const theirs = post({ body: "hi" });
    socket!.receive({ type: "post", post: theirs });
    expect(shown()).toEqual([
      ["hello", "sent"],
      ["hi", "sent"],
    ]);
    socket!.receive({ type: "removed", postId: theirs.id });
    socket!.receive({ type: "thread", status: "closed" });
    expect(shown()).toEqual([["hello", "sent"]]);
    expect(chat.getState().disabled).toBe(true);
  });

  it("says so when the reader is removed from the thread", async () => {
    let member = true;
    const { chat, ready, until } = open((call) => {
      if (!isList(call)) return undefined;
      return member ? { body: page([post()]) } : refusal(404, "thread/not-found");
    });
    await ready();
    member = false;
    FakeSocket.all[0]!.end(4403);
    await until(() => chat.getState().error !== undefined);
    expect(chat.getState()).toMatchObject({ disabled: true, error: { code: "thread/not-found" } });
    expect(FakeSocket.all).toHaveLength(1);
  });

  it("closes its connection in React Native, whose window has no events", async () => {
    const existing = Object.getOwnPropertyDescriptor(globalThis, "window");
    Object.defineProperty(globalThis, "window", { value: {}, configurable: true });
    try {
      const { chat, ready } = open((call) => (isList(call) ? { body: page([post()]) } : undefined));
      await ready();
      chat.destroy();
      expect(FakeSocket.all.map(({ readyState }) => readyState)).toEqual([3]);
    } finally {
      if (existing) Object.defineProperty(globalThis, "window", existing);
      else delete (globalThis as { window?: unknown }).window;
    }
  });

  it("says when it stops trying to connect", () => {
    jest.useFakeTimers();
    try {
      let ended = 0;
      const stop = subscribeToComments(
        "wss://api.test/live",
        FakeSocket as unknown as typeof WebSocket,
        () => {},
        { onEnd: () => ended++ },
      );
      for (let attempt = 1; attempt <= 8; attempt++) {
        expect([FakeSocket.all.length, ended]).toEqual([attempt, 0]);
        FakeSocket.all.at(-1)!.end(1006);
        jest.advanceTimersByTime(60_000);
      }
      expect([FakeSocket.all.length, ended]).toEqual([8, 1]);
      stop();
    } finally {
      jest.useRealTimers();
    }
  });

  it("refuses a key that names a public thread", async () => {
    const { chat, until } = open((call) =>
      isList(call) ? { body: page([], {}, { visibility: "public", threadId: null }) } : undefined,
    );
    await until(() => chat.getState().error !== undefined);
    expect(chat.getState()).toMatchObject({ ready: false, error: { code: "thread/not-found" } });
  });

  it("drops messages removed since, and starts again after a gap, when it reloads", async () => {
    const [first, second, third] = [post(), post(), post()];
    let answer = page([first, second, third], { nextCursor: "older" });
    const { chat, ready } = open((call) => (isList(call) ? { body: answer } : undefined));
    await ready();
    const ids = () => chat.getState().items.map(({ id }) => id);
    answer = page([second], { nextCursor: "older" });
    await chat.reload();
    expect(ids()).toEqual([first.id, second.id]);
    const later = post();
    answer = page([later], { nextCursor: "newer" });
    await chat.reload();
    expect(ids()).toEqual([later.id]);
  });

  it("opens a covered message, and reports and deletes with the post's ID", async () => {
    const covered = post({ status: "limited", covered: true, body: null });
    const mine = own();
    const { chat, calls, ready } = open((call) => {
      if (isList(call)) return { body: page([covered, mine]) };
      if (call.method === "GET")
        return { body: { ...covered, covered: undefined, body: "opened" } };
      if (call.method === "DELETE" || call.path.endsWith("/reports")) return { body: {} };
      return undefined;
    });
    await ready();
    const [theirs, ours] = chat.getState().items;
    expect(await chat.reveal(theirs!)).toEqual({ text: "opened", attachments: [] });
    await chat.report(theirs!, "spam");
    await chat.remove(ours!);
    expect(calls.slice(-3).map(({ method, path, body }) => [method, path, body])).toEqual([
      ["GET", `${POSTS}/${covered.id}`, undefined],
      ["POST", `${POSTS}/${covered.id}/reports`, { reason: "spam" }],
      ["DELETE", `${POSTS}/${mine.id}`, undefined],
    ]);
    expect(chat.getState().items.map(({ id }) => id)).toEqual([covered.id]);
  });

  it("signs in once for all of a reader's conversations, and again when the session ends", async () => {
    let ended = false;
    const signIns = (calls: Call[]) => calls.filter(({ path }) => path.endsWith("/sessions/sso"));
    const answer = (call: Call) => {
      if (!isList(call)) return undefined;
      return ended && call.session === "clas_1"
        ? refusal(401, "author/session-invalid")
        : { body: page([post()]) };
    };
    const first = open(answer, { authorId: "ada" });
    await first.ready();
    const second = open(answer, { authorId: "ada" });
    await second.ready();
    expect(signIns(second.calls)).toHaveLength(0);
    ended = true;
    // The first signs in again, and gives a session of its own.
    first.calls.length = 0;
    await first.chat.reload();
    expect(signIns(first.calls)).toHaveLength(1);
    expect(first.chat.getState().error).toBeUndefined();
  });
});
