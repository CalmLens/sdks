import { describe, expect, it, mock } from "bun:test";
import { CalmLensCommentsElement } from "../src/comments/Elements";
import { CommentsApi, CommentsApiError } from "../src/ui/comments/Api";
import { subscribeToComments } from "../src/ui/comments/Live";
import { commentsErrorMessage, DEFAULT_COMMENTS_MESSAGES } from "../src/ui/comments/Messages";
import { readSignedOut, readSignedOutAuthor, writeSignedOut } from "../src/ui/comments/Session";
import { reportWidgetLoadError, shouldStaySignedOutForToken } from "../src/ui/comments/Widget";

describe("CommentsApiError.toJSON", () => {
  it("serializes name, message, code, status and details for JSON.stringify", () => {
    const err = new CommentsApiError("thread/closed", "This thread is closed.", 403, {
      threadId: "thr_1",
    });
    expect(err.toJSON()).toEqual({
      name: "CommentsApiError",
      message: "This thread is closed.",
      code: "thread/closed",
      status: 403,
      details: { threadId: "thr_1" },
    });
    expect(JSON.parse(JSON.stringify(err))).toEqual({
      name: "CommentsApiError",
      message: "This thread is closed.",
      code: "thread/closed",
      status: 403,
      details: { threadId: "thr_1" },
    });
  });
});

describe("CommentsApi with a page pass", () => {
  const page = { thread: {}, posts: [] };

  it("gets a new pass and sends the request again when the last one ran out", async () => {
    const sent: (string | undefined)[] = [];
    let signed = 0;
    const api = new CommentsApi({
      projectId: "proj_1",
      pagePass: async () => `clct_${++signed}`,
      fetch: async (_url, init) => {
        const pass = (init.headers as Record<string, string>)["x-calmlens-page-pass"];
        sent.push(pass);
        return pass === "clct_1" && sent.length > 1
          ? Response.json({ code: "client-token/expired", message: "" }, { status: 401 })
          : Response.json(page);
      },
    });
    await api.listComments({ thread: "wall" });
    await api.postComment({ thread: { key: "wall" }, body: "Hello" });
    expect(sent).toEqual(["clct_1", "clct_1", "clct_2"]);
  });

  it("gives up after one new pass", async () => {
    let requests = 0;
    const api = new CommentsApi({
      projectId: "proj_1",
      pagePass: () => "clct_old",
      fetch: async () => {
        requests++;
        return Response.json({ code: "client-token/expired", message: "" }, { status: 401 });
      },
    });
    await expect(api.listComments({ thread: "wall" })).rejects.toMatchObject({
      code: "client-token/expired",
    });
    expect(requests).toBe(2);
  });

  it("offers the pass on the live connection", async () => {
    const offered: unknown[] = [];
    class OfferedSocket extends EventTarget {
      readyState = 0;
      constructor(_url: string, protocols?: string[]) {
        super();
        offered.push(protocols);
      }
      close() {}
    }
    const api = new CommentsApi({ projectId: "proj_1", pagePass: async () => "clct_live" });
    const unsubscribe = subscribeToComments(
      api.liveUrl("wall"),
      OfferedSocket as unknown as typeof WebSocket,
      () => {},
      { protocols: api.livePassProtocols },
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    unsubscribe();
    expect(offered).toEqual([["calmlens-page-pass", "clct_live"]]);
  });
});

describe("subscribeToComments", () => {
  class MockSocket extends EventTarget {
    static latest: MockSocket | undefined;
    readyState: number;
    closedCount = 0;
    constructor(
      readonly url: string,
      readyState = 0,
    ) {
      super();
      this.readyState = readyState;
      MockSocket.latest = this;
    }
    close() {
      this.closedCount++;
      this.readyState = 3;
    }
  }

  it("defers closing a CONNECTING socket until open fires and clears handlers", () => {
    const received: unknown[] = [];
    const unsubscribe = subscribeToComments(
      "wss://api.test/live",
      MockSocket as unknown as typeof WebSocket,
      (message) => received.push(message),
    );
    const socket = MockSocket.latest!;
    expect(socket.readyState).toBe(0);

    // Unsubscribing while CONNECTING (readyState === 0) must not call close() synchronously.
    unsubscribe();
    expect(socket.closedCount).toBe(0);

    // Messages arriving before open or after unsubscribe are ignored.
    socket.dispatchEvent(
      new MessageEvent("message", { data: JSON.stringify({ type: "post", id: "1" }) }),
    );
    expect(received).toEqual([]);

    // Once open fires, the cancelled socket closes cleanly without starting a heartbeat.
    socket.readyState = 1;
    socket.dispatchEvent(new Event("open"));
    expect(socket.closedCount).toBe(1);
  });

  it("closes an OPEN socket immediately on unsubscribe", () => {
    class OpenSocket extends MockSocket {
      constructor(url: string) {
        super(url, 1);
      }
    }
    const unsubscribe = subscribeToComments(
      "wss://api.test/live",
      OpenSocket as unknown as typeof WebSocket,
      () => {},
    );
    const socket = MockSocket.latest!;
    unsubscribe();
    expect(socket.closedCount).toBe(1);
  });
});

describe("CalmLensCommentsElement upgrade lifecycle", () => {
  it("ignores attributeChangedCallback before connectedCallback runs upgradeProperties", () => {
    const el = new CalmLensCommentsElement() as CalmLensCommentsElement & {
      isConnected: boolean;
      getAttribute: (name: string) => string | null;
    };
    const attrs = new Map([
      ["project-id", "proj_1"],
      ["thread", "thread-1"],
    ]);
    Object.defineProperty(el, "isConnected", { value: true, configurable: true });
    el.getAttribute = (name: string) => attrs.get(name) ?? null;

    // Must not attempt to render before connectedCallback upgrades own properties.
    expect(() => el.attributeChangedCallback()).not.toThrow();
  });
});

describe("SSO sign-in error reporting", () => {
  it("maps client-token/invalid and client-token/expired to distinct user-facing messages", () => {
    expect(commentsErrorMessage(DEFAULT_COMMENTS_MESSAGES, "client-token/invalid")).not.toBe(
      DEFAULT_COMMENTS_MESSAGES.failed,
    );
    expect(commentsErrorMessage(DEFAULT_COMMENTS_MESSAGES, "client-token/expired")).not.toBe(
      DEFAULT_COMMENTS_MESSAGES.failed,
    );
  });

  it("triggers onLoadError and console.warn without leaking the token on 401 client-token/invalid from POST /sessions/sso", async () => {
    const secretToken = "clct_secret_sso_token_value";
    const api = new CommentsApi({
      projectId: "proj_1",
      fetch: async (url, init) => {
        expect(init.method).toBe("POST");
        expect(url).toContain("/sessions/sso");
        return Response.json(
          { code: "client-token/invalid", message: "The client token is invalid." },
          { status: 401 },
        );
      },
    });
    const warn = mock((..._args: unknown[]) => {});
    const onLoadError = mock((_error: CommentsApiError) => {});
    const originalWarn = console.warn;
    console.warn = warn;
    try {
      let caught: unknown;
      try {
        await api.signInWithToken(secretToken, { silent: true });
      } catch (error) {
        caught = error;
        reportWidgetLoadError(error, "sign-in failed", onLoadError);
      }
      expect(caught).toBeInstanceOf(CommentsApiError);
      expect(onLoadError).toHaveBeenCalledTimes(1);
      const [reported] = onLoadError.mock.calls[0]!;
      expect(reported).toBeInstanceOf(CommentsApiError);
      expect(reported.code).toBe("client-token/invalid");
      expect(reported.status).toBe(401);
      expect(warn).toHaveBeenCalledTimes(1);
      const logged = String(warn.mock.calls[0]?.[0]);
      expect(logged).toContain("client-token/invalid");
      expect(logged).not.toContain(secretToken);
    } finally {
      console.warn = originalWarn;
    }
  });
});

describe("Author-scoped signed-out flag", () => {
  const withMockStorage = (run: (backing: Map<string, string>) => void) => {
    const backing = new Map<string, string>();
    const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    const mockStorage = {
      getItem: (key: string) => backing.get(key) ?? null,
      setItem: (key: string, value: string) => {
        backing.set(key, String(value));
      },
      removeItem: (key: string) => {
        backing.delete(key);
      },
      clear: () => {
        backing.clear();
      },
      key: (index: number) => [...backing.keys()][index] ?? null,
      get length() {
        return backing.size;
      },
    } satisfies Storage;
    Object.defineProperty(globalThis, "localStorage", {
      value: mockStorage,
      configurable: true,
      writable: true,
    });
    try {
      run(backing);
    } finally {
      if (original) Object.defineProperty(globalThis, "localStorage", original);
      else Reflect.deleteProperty(globalThis, "localStorage");
    }
  };

  it("stores authorId in signed-out storage while keeping boolean flag backwards-compatible", () => {
    withMockStorage((backing) => {
      const projectId = "proj_test";
      const key = `calmlens-comments:${projectId}:signed-out`;

      expect(readSignedOut(projectId)).toBe(false);
      expect(readSignedOutAuthor(projectId)).toBeNull();

      writeSignedOut(projectId, "user-1");
      expect(backing.get(key)).toBe("user-1");
      expect(readSignedOut(projectId)).toBe(true);
      expect(readSignedOutAuthor(projectId)).toBe("user-1");

      writeSignedOut(projectId, true);
      expect(backing.get(key)).toBe("1");
      expect(readSignedOut(projectId)).toBe(true);
      expect(readSignedOutAuthor(projectId)).toBeNull();

      writeSignedOut(projectId, false);
      expect(backing.has(key)).toBe(false);
      expect(readSignedOut(projectId)).toBe(false);
      expect(readSignedOutAuthor(projectId)).toBeNull();
    });
  });

  it("stays signed out for matching authorId or legacy '1', and allows a different authorId", () => {
    expect(shouldStaySignedOutForToken(false, null, "user-1")).toBe(false);
    expect(shouldStaySignedOutForToken(true, null, "user-2")).toBe(true);
    expect(shouldStaySignedOutForToken(true, "user-1", undefined)).toBe(true);
    expect(shouldStaySignedOutForToken(true, "user-1", "user-1")).toBe(true);
    expect(shouldStaySignedOutForToken(true, "user-1", "user-2")).toBe(false);
  });
});
