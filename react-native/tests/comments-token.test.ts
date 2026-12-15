import { describe, expect, it } from "bun:test";
import {
  type CommentsTokenState,
  createCommentsTokenController,
  hasAsyncCommentsTokenSource,
} from "../src/commentsToken";

describe("React Native CalmLensComments token resolution and refresh", () => {
  it("resolves getToken initially and re-invokes it on Retry and token/session invalidation", async () => {
    const tokens = ["clct_initial", "clct_retry", "clct_after_session_invalid", "clct_after_expired"];
    let calls = 0;
    const states: CommentsTokenState[] = [];
    const controller = createCommentsTokenController(
      {
        projectId: "proj_1",
        token: undefined,
        getToken: async () => {
          calls += 1;
          return tokens.shift() ?? null;
        },
        tokenUrl: undefined,
      },
      async () => null,
      (next) => states.push(next),
    );

    expect(controller.initialState).toEqual({ resolvedToken: null, pending: true });
    expect(await controller.loadInitial()).toBe("clct_initial");
    expect(calls).toBe(1);
    expect(states.at(-1)).toEqual({ resolvedToken: "clct_initial", pending: false });

    // Retry re-invokes getToken instead of reusing the initial token.
    expect(await controller.refresh()).toBe("clct_retry");
    expect(calls).toBe(2);
    expect(states.at(-1)).toEqual({ resolvedToken: "clct_retry", pending: false });

    // Token/session invalidation codes trigger a fresh getToken call.
    expect(await controller.handleInvalidation("author/session-invalid")).toBe(
      "clct_after_session_invalid",
    );
    expect(calls).toBe(3);
    expect(states.at(-1)).toEqual({
      resolvedToken: "clct_after_session_invalid",
      pending: false,
    });

    expect(await controller.handleInvalidation("client-token/expired")).toBe("clct_after_expired");
    expect(calls).toBe(4);
    expect(states.at(-1)).toEqual({ resolvedToken: "clct_after_expired", pending: false });
  });

  it("re-evaluates tokenUrl on refresh and leaves static token untouched", async () => {
    const urlTokens = ["clct_url_1", "clct_url_2"];
    const fetchedBodies: Array<{ url: string; body: Record<string, unknown> }> = [];
    const states: CommentsTokenState[] = [];

    const controller = createCommentsTokenController(
      {
        projectId: "proj_1",
        token: undefined,
        getToken: undefined,
        tokenUrl: "https://app.example/comments-token",
      },
      async (url, body) => {
        fetchedBodies.push({ url, body });
        return urlTokens.shift() ?? null;
      },
      (next) => states.push(next),
    );

    expect(await controller.loadInitial()).toBe("clct_url_1");
    expect(await controller.refresh()).toBe("clct_url_2");
    expect(fetchedBodies).toEqual([
      { url: "https://app.example/comments-token", body: { projectId: "proj_1" } },
      { url: "https://app.example/comments-token", body: { projectId: "proj_1" } },
    ]);
    expect(states.at(-1)).toEqual({ resolvedToken: "clct_url_2", pending: false });

    let staticGetterCalled = false;
    const staticStates: CommentsTokenState[] = [];
    const staticController = createCommentsTokenController(
      {
        projectId: "proj_1",
        token: "clct_static",
        getToken: async () => {
          staticGetterCalled = true;
          return "clct_ignored";
        },
        tokenUrl: undefined,
      },
      async () => "clct_ignored",
      (next) => staticStates.push(next),
    );

    expect(hasAsyncCommentsTokenSource({ token: "clct_static", getToken: async () => null, tokenUrl: undefined })).toBe(false);
    expect(staticController.initialState).toEqual({ resolvedToken: "clct_static", pending: false });
    expect(await staticController.loadInitial()).toBe("clct_static");
    expect(await staticController.refresh()).toBe("clct_static");
    expect(staticGetterCalled).toBe(false);
  });

  it("discards stale out-of-order getToken resolutions and ignores updates after dispose", async () => {
    let resolveFirst!: (value: string | null) => void;
    let resolveSecond!: (value: string | null) => void;
    const pendingPromises = [
      new Promise<string | null>((resolve) => {
        resolveFirst = resolve;
      }),
      new Promise<string | null>((resolve) => {
        resolveSecond = resolve;
      }),
    ];
    let index = 0;
    const states: CommentsTokenState[] = [];

    const controller = createCommentsTokenController(
      {
        projectId: "proj_1",
        token: undefined,
        getToken: () => pendingPromises[index++]!,
        tokenUrl: undefined,
      },
      async () => null,
      (next) => states.push(next),
    );

    const first = controller.loadInitial();
    const second = controller.refresh();

    resolveSecond("clct_newer");
    expect(await second).toBe("clct_newer");
    resolveFirst("clct_stale");
    await first;

    expect(states.at(-1)).toEqual({ resolvedToken: "clct_newer", pending: false });

    controller.dispose();
    const countBefore = states.length;
    await controller.refresh().catch(() => {});
    expect(states.length).toBe(countBefore);
  });
});
