import { describe, expect, it } from "bun:test";
import { CalmLensCommentsElement } from "../src/comments/Elements";
import { CommentsApiError } from "../src/ui/comments/Api";
import { subscribeToComments } from "../src/ui/comments/Live";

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
