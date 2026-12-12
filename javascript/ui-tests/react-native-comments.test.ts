import { afterEach, describe, expect, it, mock } from "bun:test";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import {
  CalmLensComments,
  type CalmLensCommentsProps,
  type HumanCheckWebViewProps,
} from "../src/react-native";
import { MockCalmLensAppClient } from "../src/testing";
import type { CommenterSession, WidgetComment, WidgetCommentPage } from "../src/ui";

// CalmLens Comments in a React Native app, rendered through react-native-web.

const SITE = "site_7Hq2Lm9Xp4Rt6Vb3Nc8K";
const THREAD = "article-1842";

// Messages named after their keys, so the tests find controls without pinning copy.
const messages = {
  commentCount: "msg:count {count}",
  commentCountOne: "msg:count 1",
  post: "msg:post",
  reply: "msg:reply",
  like: "msg:like",
  likes: "{count}",
  signIn: "msg:sign-in",
  signOut: "msg:sign-out",
  composerLabel: "msg:composer",
  replyTo: "msg:reply-to {name}",
  moreReplies: "msg:more-replies {count}",
  moreRepliesOne: "msg:more-replies-one",
  loadMore: "msg:load-more",
  pendingNote: "msg:pending-note",
  humanCheck: "msg:human-check",
  "turnstile/failed": "msg:turnstile-failed",
  "commenter/restricted": "msg:restricted",
  poweredBy: "msg:powered-by",
  loading: "msg:loading",
  sortOldest: "msg:sort-oldest",
  attachmentImage: "msg:attachment-image",
  attachmentVideo: "msg:attachment-video",
  attach: "msg:attach",
};

const comment = (id: string, overrides: Partial<WidgetComment> = {}): WidgetComment => ({
  id,
  parentId: null,
  depth: 0,
  author: { id: "cmtr_other", name: "Ada", avatarUrl: null },
  body: `body of ${id}`,
  attachments: [],
  status: "published",
  featured: false,
  likes: 0,
  liked: false,
  own: false,
  replyCount: 0,
  createdAt: Date.UTC(2026, 11, 1),
  editedAt: null,
  ...overrides,
});

const page = (
  comments: WidgetComment[],
  nextCursor: string | null = null,
  restriction: WidgetCommentPage["restriction"] = null,
): WidgetCommentPage => ({
  thread: {
    threadId: "cthr_1",
    status: "open",
    commentCount: comments.length,
    settings: {
      signIn: { sso: true, email: false },
      reactions: true,
      sort: "newest",
      theme: {
        colorScheme: "auto",
        primary: null,
        background: null,
        surface: null,
        radius: null,
        fontFamily: null,
      },
      font: null,
      avatarUploaderId: null,
      attachmentUploaderId: null,
      humanCheck: "off",
      branding: false,
    },
  },
  comments,
  nextCursor,
  restriction,
});

const session = (): CommenterSession => ({
  session: "sess_grace",
  expiresAt: Date.now() + 60_000,
  commenter: {
    id: "cmtr_me",
    siteId: SITE,
    externalId: "user-1",
    name: "Grace",
    avatar: null,
    email: null,
    replyEmails: true,
    publishedComments: 3,
    createdAt: 0,
    lastSeenAt: 0,
  } as CommenterSession["commenter"],
});

interface Sent {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: Record<string, string>;
  body: unknown;
}

/** Serves the widget API from `routes`, keyed `METHOD /path` (below the site), recording each request. */
const serve = (routes: Record<string, (sent: Sent) => unknown>) => {
  const sent: Sent[] = [];
  const fetch = mock(async (url: string, init: RequestInit) => {
    const parsed = new URL(url);
    const request: Sent = {
      method: init.method ?? "GET",
      path: parsed.pathname.replace(`/v1/comment-sites/${SITE}`, ""),
      query: parsed.searchParams,
      headers: { ...(init.headers as Record<string, string>) },
      body: init.body ? JSON.parse(String(init.body)) : undefined,
    };
    sent.push(request);
    const route = routes[`${request.method} ${request.path}`];
    if (!route) return new Response(JSON.stringify({ code: "test/no-route" }), { status: 404 });
    const result = await route(request);
    if (result instanceof Response) return result;
    return new Response(JSON.stringify(result ?? {}), { status: 200 });
  });
  return {
    fetch,
    sent,
    find: (key: string) => sent.filter((s) => `${s.method} ${s.path}` === key),
  };
};

const refuse = (code: string, status: number, details?: unknown) =>
  new Response(JSON.stringify({ code, message: code, details }), { status });

let cleanup: (() => void) | undefined;
afterEach(() => {
  cleanup?.();
  cleanup = undefined;
});

const mountComments = (
  api: ReturnType<typeof serve>,
  props: Partial<CalmLensCommentsProps> = {},
) => {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  flushSync(() =>
    root.render(
      createElement(CalmLensComments, {
        site: SITE,
        live: false,
        thread: THREAD,
        fetch: api.fetch,
        messages,
        ...props,
      }),
    ),
  );
  cleanup = () => {
    root.unmount();
    container.remove();
  };
  return within(container);
};

/** The WebView the tests hand the component: it records what the component shows in it. */
const fakeWebView = () => {
  const shown: HumanCheckWebViewProps[] = [];
  const WebView = (props: HumanCheckWebViewProps) => {
    shown.push(props);
    return createElement("div", { "data-testid": "webview" });
  };
  const send = (message: Record<string, unknown>) =>
    shown.at(-1)?.onMessage({
      nativeEvent: { data: JSON.stringify({ calmlensHumanCheck: 1, ...message }) },
    });
  return { WebView, shown, send };
};

const write = (view: ReturnType<typeof within>, label: string, text: string) =>
  fireEvent.change(view.getByLabelText(label), { target: { value: text } });

/** A response the test sends when it calls `release`. */
const held = <T>(value: T) => {
  let release!: () => void;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const respond = async () => {
    await released;
    return value;
  };
  return { respond, release };
};

describe("React Native CalmLensComments", () => {
  it("says the thread is loading until the thread replaces it", async () => {
    const first = held(page([comment("cmt_1")]));
    const view = mountComments(serve({ "GET /comments": first.respond }));
    const status = await view.findByRole("status", { name: "msg:loading" });
    expect(view.queryAllByRole("button")).toEqual([]);

    first.release();
    await view.findByRole("article", { name: "Ada" });
    expect(status.isConnected).toBe(false);
    expect(view.queryByRole("status", { name: "msg:loading" })).toBeNull();
  });

  it("keeps the comments shown while the thread loads in another order", async () => {
    const reordered = held(
      page([comment("cmt_2", { author: { id: "cmtr_b", name: "Bo", avatarUrl: null } })]),
    );
    const api = serve({
      "GET /comments": ({ query }) =>
        query.get("sort") === "oldest" ? reordered.respond() : page([comment("cmt_1")]),
    });
    const view = mountComments(api);
    await view.findByRole("article", { name: "Ada" });

    fireEvent.click(view.getByRole("button", { name: "msg:sort-oldest" }));
    await waitFor(() => expect(api.find("GET /comments")).toHaveLength(2));
    // Still the first order's comment, not an emptied thread.
    view.getByRole("article", { name: "Ada" });
    expect(view.queryByRole("status", { name: "msg:loading" })).toBeNull();

    reordered.release();
    await view.findByRole("article", { name: "Bo" });
  });

  it("signs the reader out on the server too, then reloads the thread signed out", async () => {
    const api = serve({
      "POST /sessions/sso": () => session(),
      "GET /comments": () => page([comment("cmt_1")]),
      "DELETE /sessions/current": () => new Response(null, { status: 204 }),
    });
    const onSessionChange = mock((_commenter: unknown) => {});
    const view = mountComments(api, { getToken: async () => "clct_token", onSessionChange });

    fireEvent.click(await view.findByRole("button", { name: "msg:sign-out" }));

    await waitFor(() => expect(api.find("DELETE /sessions/current")).toHaveLength(1));
    expect(api.find("DELETE /sessions/current")[0]?.headers.authorization).toBe(
      "Bearer sess_grace",
    );
    expect(onSessionChange).toHaveBeenLastCalledWith(null);
    await view.findByRole("button", { name: "msg:sign-in" });
    await waitFor(() => expect(api.find("GET /comments").length).toBeGreaterThan(1));
    expect(api.find("GET /comments").at(-1)?.headers.authorization).toBeUndefined();
  });

  it("signs the app's user in with its token, then loads the thread and posts as them", async () => {
    const api = serve({
      "POST /sessions/sso": () => session(),
      "GET /comments": () => page([comment("cmt_1")]),
      "POST /comments": ({ body }) =>
        comment("cmt_new", {
          body: (body as { body: string }).body,
          own: true,
          author: { id: "cmtr_me", name: "Grace", avatarUrl: null },
        }),
    });
    const getToken = mock(async () => "clct_token");
    const onCountChange = mock((_count: number) => {});
    const view = mountComments(api, {
      getToken,
      onCountChange,
      url: "https://news.example/1842",
      title: "  A headline  ",
    });

    await view.findByRole("article", { name: "Ada" });
    expect(api.find("POST /sessions/sso")[0]?.body).toEqual({ token: "clct_token", silent: true });
    // The thread loads as the signed-in reader.
    expect(api.find("GET /comments")[0]?.headers.authorization).toBe("Bearer sess_grace");
    expect(api.find("GET /comments")[0]?.query.get("thread")).toBe(THREAD);

    write(view, messages.composerLabel, "From the app");
    fireEvent.click(view.getByRole("button", { name: messages.post }));
    await waitFor(() => expect(view.getAllByRole("article")).toHaveLength(2));
    expect(api.find("POST /comments")[0]?.body).toEqual({
      thread: { key: THREAD, url: "https://news.example/1842", title: "A headline" },
      body: "From the app",
    });
    expect(onCountChange).toHaveBeenLastCalledWith(2);
  });

  it("shows a banned reader a notice in place of the comment box and Reply", async () => {
    const api = serve({
      "POST /sessions/sso": () => session(),
      "GET /comments": () => page([comment("cmt_1")], null, { status: "banned", until: null }),
    });
    const view = mountComments(api, { getToken: async () => "clct_token" });
    await view.findByText("msg:restricted");
    expect(api.find("GET /comments")[0]?.headers.authorization).toBe("Bearer sess_grace");
    expect(view.queryByLabelText(messages.composerLabel)).toBeNull();
    expect(view.queryByRole("button", { name: messages.reply })).toBeNull();
  });

  it("links to CalmLens Comments under the thread only when the thread says to", async () => {
    const branded = page([comment("cmt_1")]);
    branded.thread.settings.branding = true;
    const open = mock((_url?: string | URL) => null);
    const original = window.open;
    window.open = open as unknown as typeof window.open;
    try {
      const shown = mountComments(serve({ "GET /comments": () => branded }));
      fireEvent.click(await shown.findByRole("link", { name: "msg:powered-by" }));
      await waitFor(() =>
        expect(String(open.mock.calls[0]?.[0])).toBe("https://calmlens.com/comments"),
      );
    } finally {
      window.open = original;
    }
    cleanup?.();

    const hidden = mountComments(serve({ "GET /comments": () => page([comment("cmt_1")]) }));
    await hidden.findByRole("article", { name: "Ada" });
    expect(hidden.queryByRole("link", { name: "msg:powered-by" })).toBeNull();
  });

  it("keeps a reader whose profile was deleted signed out until they press Sign in", async () => {
    const api = serve({
      "POST /sessions/sso": ({ body }) =>
        (body as { silent?: boolean }).silent
          ? new Response(JSON.stringify({ code: "commenter/erased", message: "erased" }), {
              status: 409,
            })
          : session(),
      "GET /comments": () => page([comment("cmt_1")]),
    });
    const view = mountComments(api, { getToken: async () => "clct_token" });

    fireEvent.click(await view.findByRole("button", { name: messages.signIn }));
    await view.findByLabelText(messages.composerLabel);
    expect(api.find("POST /sessions/sso").map((sent) => sent.body)).toEqual([
      { token: "clct_token", silent: true },
      { token: "clct_token" },
    ]);
  });

  it("asks the app to sign the reader in when it has no token", async () => {
    const api = serve({ "GET /comments": () => page([comment("cmt_1")]) });
    const onSignInRequest = mock(() => {});
    const view = mountComments(api, { getToken: async () => null, onSignInRequest });

    fireEvent.click(await view.findByRole("button", { name: messages.signIn }));
    await waitFor(() => expect(onSignInRequest).toHaveBeenCalledTimes(1));
    expect(api.find("POST /sessions/sso")).toHaveLength(0);
    expect(view.queryByLabelText(messages.composerLabel)).toBeNull();
  });

  it("runs the site's human check in the app's WebView, then posts with the pass", async () => {
    let posts = 0;
    const api = serve({
      "POST /sessions/sso": () => session(),
      "GET /comments": () => page([]),
      "POST /human-check": () => ({ pass: "clhp_pass", expiresAt: Date.now() + 600_000 }),
      "POST /comments": () =>
        ++posts === 1
          ? refuse("human-check/required", 403, { mode: "always", action: "comment-post" })
          : comment("cmt_new", { own: true, status: "pending" }),
    });
    const webView = fakeWebView();
    const view = mountComments(api, {
      getToken: async () => "clct_token",
      WebView: webView.WebView,
      cdnBaseUrl: "https://cdn.example/v1",
    });

    await view.findByLabelText(messages.composerLabel);
    write(view, messages.composerLabel, "Hello");
    fireEvent.click(view.getByRole("button", { name: messages.post }));

    await waitFor(() => expect(webView.shown.length).toBeGreaterThan(0));
    const url = new URL(webView.shown.at(-1)!.source.uri);
    expect(url.origin + url.pathname).toBe("https://cdn.example/v1/embed/human-check");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      channel: "native",
      action: "comment-post",
      appearance: "always",
      theme: "light",
    });

    webView.send({ type: "token", token: "turnstile-token" });
    await view.findByText(messages.pendingNote);
    expect(api.find("POST /human-check")[0]?.headers["x-turnstile-token"]).toBe("turnstile-token");
    expect(api.find("POST /comments")[1]?.headers["x-calmlens-human-pass"]).toBe("clhp_pass");
    // The check is gone once passed.
    expect(view.queryByTestId("webview")).toBeNull();
  });

  it("tells the reader the check failed when the app gave no WebView to show it in", async () => {
    const api = serve({
      "POST /sessions/sso": () => session(),
      "GET /comments": () => page([]),
      "POST /comments": () =>
        refuse("human-check/required", 403, { mode: "invisible", action: "comment-post" }),
    });
    const view = mountComments(api, { getToken: async () => "clct_token" });

    await view.findByLabelText(messages.composerLabel);
    write(view, messages.composerLabel, "Hello");
    fireEvent.click(view.getByRole("button", { name: messages.post }));

    expect((await view.findByRole("alert")).textContent).toBe(messages["turnstile/failed"]);
    expect(api.find("POST /comments")).toHaveLength(1);
  });

  it("loads more replies and more comments", async () => {
    const api = serve({
      "GET /comments": ({ query }) =>
        query.get("parentId") === "cmt_1"
          ? page([comment("cmt_r2", { parentId: "cmt_1", depth: 1 })])
          : query.get("cursor") === "c2"
            ? page([comment("cmt_2")])
            : page(
                [
                  comment("cmt_1", {
                    replyCount: 2,
                    replies: [comment("cmt_r1", { parentId: "cmt_1", depth: 1 })],
                  }),
                ],
                "c2",
              ),
    });
    const view = mountComments(api);
    const bodies = () => view.queryAllByRole("article").map((article) => article.textContent);

    await waitFor(() => expect(view.getAllByRole("article")).toHaveLength(2));
    fireEvent.click(view.getByRole("button", { name: "msg:more-replies-one" }));
    await waitFor(() => expect(view.getAllByRole("article")).toHaveLength(3));
    expect(api.find("GET /comments")[1]?.query.get("sort")).toBe("oldest");
    fireEvent.click(view.getByRole("button", { name: messages.loadMore }));
    await waitFor(() => expect(view.getAllByRole("article")).toHaveLength(4));
    const order = bodies().map((text) => /body of (cmt_r?\d+)/.exec(text ?? "")?.[1]);
    expect(order).toEqual(["cmt_1", "cmt_r1", "cmt_r2", "cmt_2"]);
  });

  it("shows a comment's picture and video attachments with their labels and preview images", async () => {
    const pictureUrl = "https://cdn.example/v1/assets/proj/asset_picture/rendered";
    const picturePreviewUrl = "https://cdn.example/v1/assets/proj/asset_picture/preview";
    const videoUrl = "https://cdn.example/v1/assets/proj/asset_video/rendered";
    const videoPreviewUrl = "https://cdn.example/v1/assets/proj/asset_video/preview";
    const threadPage = page([
      comment("cmt_1", {
        attachments: [
          {
            assetId: "asset_picture",
            type: "image",
            url: pictureUrl,
            previewUrl: picturePreviewUrl,
          },
          {
            assetId: "asset_video",
            type: "video",
            url: videoUrl,
            previewUrl: videoPreviewUrl,
          },
        ],
      }),
    ]);
    threadPage.thread.settings.attachmentUploaderId = "upl_attach";
    const open = mock((_url?: string | URL) => null);
    const original = window.open;
    window.open = open as unknown as typeof window.open;
    try {
      const view = mountComments(
        serve({
          "POST /sessions/sso": () => session(),
          "GET /comments": () => threadPage,
        }),
        { getToken: async () => "clct_token" },
      );

      const picture = await view.findByTestId("comment.cmt_1.attachment.asset_picture");
      const video = view.getByTestId("comment.cmt_1.attachment.asset_video");
      expect(view.getByRole("button", { name: messages.attachmentImage })).toBe(picture);
      expect(view.getByRole("button", { name: messages.attachmentVideo })).toBe(video);
      await waitFor(() => {
        expect(picture.querySelector("img")?.getAttribute("src")).toBe(picturePreviewUrl);
        expect(video.querySelector("img")?.getAttribute("src")).toBe(videoPreviewUrl);
      });
      expect(view.queryByRole("button", { name: messages.attach })).toBeNull();

      fireEvent.click(picture);
      fireEvent.click(video);
      await waitFor(() =>
        expect(open.mock.calls.map((call) => String(call[0]))).toEqual([pictureUrl, videoUrl]),
      );
    } finally {
      window.open = original;
    }
  });
});

it("uploads only the files kept in a native draft and posts the resulting bundle", async () => {
  const data = page([]);
  data.thread.settings.attachmentUploaderId = "upl_attachments";
  const api = serve({
    "POST /sessions/sso": () => session(),
    "GET /comments": () => data,
    "POST /comment-attachments": () => ({
      uploaderId: "upl_attachments",
      bundleId: "bundle_1",
      tokens: ["tok_1", "tok_2"],
    }),
    "POST /comments": () => comment("cmt_uploaded", { own: true }),
  });
  const tokens: string[] = [];
  const view = mountComments(api, {
    getToken: () => "clct_token",
    pick: async () => [
      new File(["img"], "cat.png", { type: "image/png" }),
      new File(["vid"], "dog.mp4", { type: "video/mp4" }),
    ],
    createUploadClient: (options) => {
      tokens.push(String(options.token));
      return new MockCalmLensAppClient({
        ...options,
        mockOptions: { moderate: () => "allowed", uploader: { access: "token" } },
      });
    },
  });
  fireEvent.click(await view.findByRole("button", { name: messages.attach }));
  fireEvent.click(await view.findByRole("button", { name: /cat.png/ }));
  write(view, messages.composerLabel, "My dog");
  fireEvent.click(view.getByRole("button", { name: messages.post }));
  await waitFor(() =>
    expect(api.find("POST /comments").map((req) => req.body)).toEqual([
      { thread: { key: THREAD }, body: "My dog", bundleId: "bundle_1" },
    ]),
  );
  expect(tokens).toEqual(["tok_1"]);
  expect(api.find("POST /comment-attachments")[0]?.headers.authorization).toBe("Bearer sess_grace");
});

it("updates and removes live native comments and closes the connection on unmount", async () => {
  let socket: EventTarget | undefined;
  let closed = false;
  class Connection extends EventTarget {
    constructor() {
      super();
      socket = this;
    }
    close() {
      closed = true;
    }
  }
  const api = serve({ "GET /comments": () => page([]) });
  const view = mountComments(api, {
    live: true,
    WebSocket: Connection as unknown as typeof WebSocket,
  });
  await waitFor(() => expect(socket).toBeInstanceOf(Connection));
  const send = (data: unknown) =>
    socket?.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(data) }));
  send({ type: "comment", comment: comment("fresh") });
  await view.findByText("body of fresh");
  send({ type: "comment", comment: comment("fresh", { body: "changed" }) });
  await view.findByText("changed");
  expect(view.getAllByRole("article")).toHaveLength(1);
  send({ type: "removed", commentId: "fresh" });
  await waitFor(() => expect(view.queryByText("changed")).toBeNull());
  cleanup?.();
  cleanup = undefined;
  expect(closed).toBe(true);
});
