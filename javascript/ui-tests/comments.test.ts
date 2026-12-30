import { afterEach, beforeEach, describe, expect, it, mock, onTestFinished } from "bun:test";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import {
  flushSync as flushSvelte,
  hydrate as hydrateSvelte,
  mount as mountSvelte,
  tick as tickSvelte,
  unmount as unmountSvelte,
} from "svelte";
import { createApp, h } from "vue";
import "../src/elements";
import { CalmLensCommentsElement } from "../src/elements";
import * as react from "../src/react";
import * as svelte from "../src/svelte/index.js";
import { MockCalmLensAppClient } from "../src/testing";
import {
  CommentsApi,
  type CommentsWidgetOptions,
  contrastRatio,
  createCommentsWidget,
  fillCommentCounts,
  type WidgetPost,
} from "../src/ui";
import { COMMENTS_STYLES } from "../src/ui/comments/Styles";
import { formatDateTime } from "../src/ui/DateTime";
import * as vue from "../src/vue";
import { author, comment, PROJECT, page, session } from "./comment-fixtures";

const THREAD = "article-1842";

// Messages named after their keys, so the tests find controls without pinning copy.
const messages = {
  commentCount: "msg:count {count}",
  commentCountOne: "msg:count 1",
  post: "msg:post",
  "author/restricted": "msg:restricted",
  restrictedUntil: "msg:restricted-until {until}",
  reply: "msg:reply",
  edit: "msg:edit",
  save: "msg:save",
  delete: "msg:delete",
  moreActions: "msg:more-actions",
  report: "msg:report",
  reportSend: "msg:report-send",
  like: "msg:like",
  likes: "{count}",
  signIn: "msg:sign-in",
  sendCode: "msg:send-code",
  verify: "msg:verify",
  emailLabel: "msg:email",
  humanCheck: "msg:human-check",
  humanCheckPrompt: "msg:human-check-prompt",
  humanCheckWaiting: "msg:human-check-waiting",
  signInHumanCheckPrompt: "msg:sign-in-human-check-prompt",
  haveCode: "msg:have-code",
  codePrompt: "msg:code-prompt {email}",
  codeSent: "msg:code-sent {email}",
  replyEmails: "msg:reply-emails",
  codeLabel: "msg:code",
  nameLabel: "msg:name",
  composerLabel: "msg:composer",
  replyTo: "msg:reply-to {name}",
  moreReplies: "msg:more-replies {count}",
  moreRepliesOne: "msg:more-replies-one",
  newCommentsOne: "msg:new-comments-one",
  loading: "msg:loading",
  loadMore: "msg:load-more",
  sort: "msg:sort",
  limited: "msg:limited",
  pendingNote: "msg:pending-note",
  limitedNote: "msg:limited-note",
  maskedNote: "msg:masked-note",
  refused: "msg:refused",
  editRefused: "msg:edit-refused",
  posted: "msg:posted",
  closed: "msg:closed",
  empty: "msg:empty",
  poweredBy: "msg:powered-by",
  account: "msg:account",
  downloadData: "msg:download",
  deleteAccount: "msg:delete-account",
  deleteAccountConfirm: "msg:delete-account-confirm",
  deleteAccountConfirmSso: "msg:delete-account-confirm-sso",
  signOut: "msg:sign-out",
  signInPrompt: "msg:sign-in-prompt",
  signedInAs: "msg:signed-in {name}",
  deletedPlaceholder: "msg:deleted-placeholder",
  avatar: "msg:avatar",
  avatarPending: "msg:avatar-pending",
  avatarBlocked: "msg:avatar-blocked",
  avatarRemove: "msg:avatar-remove",
  avatarChange: "msg:avatar-change",
  avatarUploading: "msg:avatar-uploading",
  attach: "msg:attach",
  attachmentRemove: "msg:attachment-remove {name}",
  attachmentUploading: "msg:attachment-uploading",
  attachmentImage: "msg:attachment-image",
  attachmentVideo: "msg:attachment-video",
  "post/rate-limited": "msg:rate-limited",
  "post-attachments/disabled": "msg:attachments-disabled",
  "post-attachments/too-many": "msg:attachments-too-many",
  failed: "msg:failed",
};

/** A commenter token for `user`: the widget reads its user ID to tell users apart. */
const EXPIRES = Date.now() + 3_600_000;
const token = (user: string, profile: { n?: string; a?: string } = {}) =>
  `clct_${btoa(JSON.stringify({ v: 1, p: PROJECT, k: "clsk_x", e: EXPIRES, a: { u: user, n: user, ...profile } })).replaceAll("=", "")}.${"a".repeat(64)}`;

const mockUploadToken = (uploaderId: string) =>
  `clct_${btoa(JSON.stringify({ v: 1, p: "project-1", k: "clsk_mock", e: EXPIRES, u: { u: uploaderId } })).replaceAll("=", "")}.${"a".repeat(64)}`;

interface Sent {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: Record<string, string>;
  body: unknown;
}

/** Serves the widget API from `routes`, keyed `METHOD /path` (below the project), recording each request. */
const serve = (routes: Record<string, (sent: Sent) => unknown>) => {
  const sent: Sent[] = [];
  const fetch = mock(async (url: string, init: RequestInit) => {
    const parsed = new URL(url);
    const request: Sent = {
      method: init.method ?? "GET",
      path: parsed.pathname.replace(new RegExp(`^/v1/(?:discussions|projects)/${PROJECT}`), ""),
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

const refuse = (code: string, status = 400) =>
  new Response(JSON.stringify({ code, message: code }), { status });

/** A WebSocket the tests drive: `latest` is the last one opened. */
class FakeSocket extends EventTarget {
  static latest: FakeSocket | undefined;
  readonly url: string;
  closed = false;
  constructor(url: string) {
    super();
    this.url = url;
    FakeSocket.latest = this;
  }
  close() {
    this.closed = true;
  }
  send(data: unknown) {
    this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(data) }));
  }
}

let cleanup: (() => void) | undefined;
beforeEach(() => {
  localStorage.clear();
  FakeSocket.latest = undefined;
});
afterEach(() => {
  cleanup?.();
  cleanup = undefined;
});

/** Mounts `<calmlens-comments>` with `props` set as properties and the API served by `api`. */
const mountElement = (
  api: ReturnType<typeof serve>,
  attributes: Record<string, string> = {},
  properties: Partial<CommentsWidgetOptions> = {},
) => {
  const element = document.createElement("calmlens-comments");
  element.setAttribute("project-id", PROJECT);
  element.setAttribute("thread", THREAD);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  Object.assign(element, {
    fetch: api.fetch,
    WebSocket: FakeSocket,
    messages,
    ...properties,
  });
  document.body.append(element);
  cleanup = () => element.remove();
  return element;
};

const articles = (container: HTMLElement) =>
  within(container)
    .queryAllByRole("article")
    .map((article) => article.getAttribute("data-cl-comment-id"));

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

describe("<calmlens-comments>", () => {
  it("says the thread is loading, with nothing to act on, until the thread replaces it", async () => {
    const first = held(page([comment("cmt_1")]));
    const element = mountElement(serve({ "GET /posts": first.respond }));
    const status = await within(element).findByRole("status", { name: "msg:loading" });
    expect(element.getAttribute("aria-busy")).toBe("true");
    expect(within(element).queryAllByRole("button")).toEqual([]);
    expect(within(element).queryAllByRole("article")).toEqual([]);

    first.release();
    await waitFor(() => expect(articles(element)).toEqual(["cmt_1"]));
    expect(status.isConnected).toBe(false);
    expect(within(element).queryByRole("status", { name: "msg:loading" })).toBeNull();
    expect(element.getAttribute("aria-busy")).toBe("false");
  });

  it("says another thread is loading while it switches to it, then shows that thread", async () => {
    const next = held(page([comment("cmt_9")]));
    const element = mountElement(
      serve({
        "GET /posts": ({ query }) =>
          query.get("thread") === "article-9" ? next.respond() : page([comment("cmt_1")]),
      }),
    );
    await waitFor(() => expect(articles(element)).toEqual(["cmt_1"]));

    element.setAttribute("thread", "article-9");
    await within(element).findByRole("status", { name: "msg:loading" });
    expect(articles(element)).toEqual([]);

    next.release();
    await waitFor(() => expect(articles(element)).toEqual(["cmt_9"]));
    expect(within(element).queryByRole("status", { name: "msg:loading" })).toBeNull();
  });

  it("keeps the comment box out of reach while a signed-in reader's thread loads", async () => {
    localStorage.setItem(`calmlens-comments:${PROJECT}`, JSON.stringify(session()));
    const first = held(page([]));
    const element = mountElement(serve({ "GET /posts": first.respond }));
    await within(element).findByRole("status", { name: "msg:loading" });
    expect(within(element).queryAllByRole("textbox")).toEqual([]);

    first.release();
    await within(element).findByRole("textbox", { name: "msg:composer" });
  });

  it("loads the thread with its first replies, then more replies and more comments", async () => {
    const api = serve({
      "GET /posts": ({ query }) =>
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
    const element = mountElement(api);
    await waitFor(() => expect(articles(element)).toEqual(["cmt_1", "cmt_r1"]));
    expect(api.sent[0]?.query.get("thread")).toBe(THREAD);
    expect(within(element.parentElement!).getByRole("region", { name: "msg:count 2" })).toBe(
      element,
    );

    fireEvent.click(within(element).getByRole("button", { name: "msg:more-replies-one" }));
    await waitFor(() => expect(articles(element)).toEqual(["cmt_1", "cmt_r1", "cmt_r2"]));
    expect(api.find("GET /posts")[1]?.query.get("parentId")).toBe("cmt_1");
    expect(within(element).queryByRole("button", { name: /msg:more-replies/ })).toBeNull();

    fireEvent.click(within(element).getByRole("button", { name: "msg:load-more" }));
    await waitFor(() => expect(articles(element)).toEqual(["cmt_1", "cmt_r1", "cmt_r2", "cmt_2"]));
    expect(api.find("GET /posts")[2]?.query.get("cursor")).toBe("c2");
    expect(document.activeElement?.getAttribute("data-cl-comment-id")).toBe("cmt_2");
  });

  it("tells the page and its console why the thread couldn't load", async () => {
    const warn = mock((..._messages: unknown[]) => {});
    const original = console.warn;
    console.warn = warn;
    try {
      const api = serve({ "GET /posts": () => refuse("project/origin-not-allowed", 403) });
      const element = mountElement(api);
      const failure = await new Promise<{ code: string; status?: number }>((resolve) =>
        element.addEventListener("calmlens-load-error", (event) => resolve(event.detail)),
      );
      expect([failure.code, failure.status]).toEqual(["project/origin-not-allowed", 403]);
      expect(String(warn.mock.calls[0]?.[0])).toContain("project/origin-not-allowed");
      // A refusal isn't tried again.
      expect(api.find("GET /posts")).toHaveLength(1);
    } finally {
      console.warn = original;
    }
  });

  it("loads the thread again in the order the reader picks", async () => {
    const api = serve({ "GET /posts": () => page([comment("cmt_1")]) });
    const element = mountElement(api);
    const select = (await within(element).findByRole("combobox", {
      name: "msg:sort",
    })) as HTMLSelectElement;
    expect(
      [...select.querySelectorAll("option")].map((option) => ({
        value: option.value,
        hasCheckIcon: Boolean(
          option.querySelector(
            'svg[data-cl-part="comments-select-check"][aria-hidden="true"] path',
          ),
        ),
        iconHasNoText:
          option.querySelector('[data-cl-part="comments-select-check"]')?.textContent === "",
      })),
    ).toEqual([
      { value: "newest", hasCheckIcon: true, iconHasNoText: true },
      { value: "oldest", hasCheckIcon: true, iconHasNoText: true },
      { value: "top", hasCheckIcon: true, iconHasNoText: true },
    ]);

    fireEvent.change(select, { target: { value: "oldest" } });
    await waitFor(() => expect(api.find("GET /posts")[1]?.query.get("sort")).toBe("oldest"));

    element.icons = { check: "M4 12l5 5L20 6" };
    expect(select.value).toBe("oldest");
    expect(
      [...select.querySelectorAll('[data-cl-part="comments-select-check"] path')].map((path) =>
        path.getAttribute("d"),
      ),
    ).toEqual(["M4 12l5 5L20 6", "M4 12l5 5L20 6", "M4 12l5 5L20 6"]);
  });

  it("links to CalmLens Comments under the thread only when the thread says to", async () => {
    const shown = mountElement(
      serve({ "GET /posts": () => page([], null, [{}, { branding: true }]) }),
    );
    const link = await within(shown).findByRole("link", { name: "msg:powered-by" });
    expect(link.getAttribute("href")).toBe(
      "https://calmlens.com/comments?utm_source=comments-widget",
    );
    expect(link.querySelector("svg")).toBeNull();
    cleanup?.();

    const logoShown = mountElement(
      serve({ "GET /posts": () => page([], null, [{}, { branding: true }]) }),
      {},
      { messages: { ...messages, poweredBy: "msg:by CalmLens" } },
    );
    const logoLink = await within(logoShown).findByRole("link", { name: "msg:by CalmLens" });
    expect(logoLink.getAttribute("href")).toBe(
      "https://calmlens.com/comments?utm_source=comments-widget",
    );
    expect(logoLink.querySelector("svg")?.tagName.toLowerCase()).toBe("svg");
    expect(logoLink.textContent).toBe("msg:by");
    expect(logoLink.textContent).not.toContain("CalmLens");
    cleanup?.();

    const hidden = mountElement(serve({ "GET /posts": () => page([comment("cmt_1")]) }));
    await waitFor(() => expect(articles(hidden)).toEqual(["cmt_1"]));
    expect(within(hidden).queryByRole("link", { name: "msg:powered-by" })).toBeNull();
  });

  it("shows only the relevant empty, sign-in, and closed prompts", async () => {
    const signedOutOpen = mountElement(
      serve({ "GET /posts": () => page([], null, [{ postCount: 0 }]) }),
    );
    await within(signedOutOpen).findByText("msg:sign-in-prompt");
    const header = signedOutOpen.querySelector<HTMLElement>('[data-cl-part="comments-header"]')!;
    expect(within(header).getByRole("button", { name: "msg:sign-in" }).textContent).toBe(
      "msg:sign-in",
    );
    expect(within(signedOutOpen).queryByText("msg:empty")).toBeNull();
    cleanup?.();

    const signedOutWithComments = mountElement(
      serve({ "GET /posts": () => page([comment("cmt_1")]) }),
    );
    await waitFor(() => expect(articles(signedOutWithComments)).toEqual(["cmt_1"]));
    expect(
      within(signedOutWithComments).getByRole("button", { name: "msg:sign-in" }).textContent,
    ).toBe("msg:sign-in");
    expect(within(signedOutWithComments).queryByText("msg:sign-in-prompt")).toBeNull();
    cleanup?.();

    const ssoHost = document.body.appendChild(document.createElement("div"));
    const ssoWidget = createCommentsWidget(ssoHost, {
      projectId: PROJECT,
      thread: THREAD,
      fetch: serve({
        "GET /posts": () =>
          page([comment("cmt_1")], null, [{}, { signIn: { sso: true, email: false } }]),
      }).fetch,
      WebSocket: FakeSocket as unknown as typeof WebSocket,
      messages,
    });
    await within(ssoHost).findByText("msg:sign-in-prompt");
    expect(within(ssoHost).queryByRole("button", { name: "msg:sign-in" })).toBeNull();
    ssoWidget.destroy();
    ssoHost.remove();

    const signedInOpen = mountElement(
      serve({
        "POST /sessions/sso": () => session(),
        "GET /posts": () => page([], null, [{ postCount: 0 }]),
      }),
      { token: token("user-1") },
    );
    await within(signedInOpen).findByRole("textbox", { name: "msg:composer" });
    const signedInHeader = signedInOpen.querySelector<HTMLElement>(
      '[data-cl-part="comments-header"]',
    )!;
    expect(
      within(signedInHeader)
        .getByRole("button", { name: "msg:account" })
        .getAttribute("aria-expanded"),
    ).toBe("false");
    expect(within(signedInOpen).getByText("msg:empty").textContent).toBe("msg:empty");
    expect(within(signedInOpen).queryByText("msg:sign-in-prompt")).toBeNull();
    cleanup?.();

    const signedOutClosed = mountElement(
      serve({ "GET /posts": () => page([], null, [{ status: "closed", postCount: 0 }]) }),
    );
    await within(signedOutClosed).findByText("msg:closed");
    expect(within(signedOutClosed).queryByText("msg:sign-in-prompt")).toBeNull();
    expect(within(signedOutClosed).queryByText("msg:empty")).toBeNull();
  });

  it("exchanges the page's commenter token for a session it keeps per project", async () => {
    const api = serve({
      "POST /sessions/sso": () => session(),
      "GET /posts": () => page([]),
    });
    const sessions: unknown[] = [];
    const element = mountElement(api, { token: token("user-1") });
    element.addEventListener("calmlens-session-change", (event) =>
      sessions.push(event.detail?.name ?? null),
    );
    await within(element).findByRole("textbox", { name: "msg:composer" });
    expect(api.find("POST /sessions/sso")[0]?.body).toEqual({
      token: token("user-1"),
      silent: true,
    });
    // The thread is read as the signed-in commenter, so their own pending comments show.
    expect(api.find("GET /posts")[0]?.headers.authorization).toBe("Bearer clas_Grace");
    expect(sessions).toEqual(["Grace"]);
    element.remove();

    // Another page of the project: the saved session is used, and the same user's token isn't sent again.
    const again = serve({ "GET /posts": () => page([]) });
    const next = mountElement(again, { token: token("user-1") });
    await within(next).findByRole("textbox", { name: "msg:composer" });
    expect(again.find("POST /sessions/sso")).toHaveLength(0);
    expect(again.sent[0]?.headers.authorization).toBe("Bearer clas_Grace");
  });

  it("replaces the saved session when the page signs in another user", async () => {
    localStorage.setItem(
      `calmlens-comments:${PROJECT}`,
      JSON.stringify(session("Grace", "user-1")),
    );
    const api = serve({
      "POST /sessions/sso": () => session("Linus", "user-2"),
      "GET /posts": () => page([]),
    });
    const element = mountElement(api, { token: token("user-2") });
    await within(element).findByText("msg:signed-in Linus");
    expect(api.find("POST /sessions/sso")).toHaveLength(1);
  });

  it("follows the project's sign-in when it changes the reader's name or picture, keeping the session", async () => {
    const renamed = token("user-1", { n: "Grace Hopper", a: "https://example.com/grace.png" });
    const first = serve({
      "POST /sessions/sso": () => session("Grace"),
      "GET /posts": () => page([]),
    });
    const element = mountElement(first, { token: token("user-1", { n: "Grace" }) });
    await within(element).findByText("msg:signed-in Grace");
    element.remove();

    // The same token on another page: nothing to refresh.
    const same = serve({ "GET /posts": () => page([]) });
    const unchanged = mountElement(same, { token: token("user-1", { n: "Grace" }) });
    await within(unchanged).findByText("msg:signed-in Grace");
    expect(same.find("POST /me/sso-profile")).toHaveLength(0);
    unchanged.remove();

    // The project's sign-in now has a new name and picture: the profile follows in the background.
    const api = serve({
      "POST /me/sso-profile": () => session("Grace Hopper").author,
      "GET /posts": () => page([]),
    });
    const next = mountElement(api, { token: renamed });
    await within(next).findByText("msg:signed-in Grace Hopper");
    expect(api.find("POST /me/sso-profile")[0]?.body).toEqual({ token: renamed });
    expect(api.find("POST /me/sso-profile")[0]?.headers.authorization).toBe("Bearer clas_Grace");
    expect(api.find("POST /sessions/sso")).toHaveLength(0);
    next.remove();

    // Once followed, the same token isn't sent again.
    const after = serve({ "GET /posts": () => page([]) });
    const later = mountElement(after, { token: renamed });
    await within(later).findByText("msg:signed-in Grace Hopper");
    expect(after.find("POST /me/sso-profile")).toHaveLength(0);
  });

  it("follows the project's sign-in through a getToken set after the widget was made", async () => {
    const first = serve({
      "POST /sessions/sso": () => session("Grace"),
      "GET /posts": () => page([]),
    });
    const element = mountElement(first, { token: token("user-1", { n: "Grace" }) });
    await within(element).findByText("msg:signed-in Grace");
    element.remove();

    // A page that sets getToken from script once the element is already showing, as happens
    // when the property is set before the element is defined.
    const renamed = token("user-1", { n: "Grace Hopper" });
    const api = serve({
      "POST /me/sso-profile": () => session("Grace Hopper").author,
      "GET /posts": () => page([]),
    });
    const next = mountElement(api);
    await within(next).findByText("msg:signed-in Grace");
    Object.assign(next, { getToken: async () => renamed });
    await within(next).findByText("msg:signed-in Grace Hopper");
    expect(api.find("POST /me/sso-profile")[0]?.body).toEqual({ token: renamed });
    expect(api.find("POST /sessions/sso")).toHaveLength(0);
  });

  it("keeps a reader whose profile was deleted signed out, quietly, until they press Sign in", async () => {
    const warn = mock((..._messages: unknown[]) => {});
    const originalWarn = console.warn;
    console.warn = warn;
    try {
      const api = serve({
        "POST /sessions/sso": ({ body }) =>
          (body as { silent?: boolean }).silent ? refuse("author/erased", 409) : session(),
        "GET /posts": () => page([]),
      });
      const loadErrors: unknown[] = [];
      const element = mountElement(api, { token: token("user-1") });
      element.addEventListener("calmlens-load-error", (event) => loadErrors.push(event.detail));
      fireEvent.click(await within(element).findByRole("button", { name: "msg:sign-in" }));
      expect(within(element).queryByRole("alert")).toBeNull();
      expect(loadErrors).toEqual([]);
      expect(warn).not.toHaveBeenCalled();
      await within(element).findByRole("textbox", { name: "msg:composer" });
      expect(api.find("POST /sessions/sso").map((sent) => sent.body)).toEqual([
        { token: token("user-1"), silent: true },
        { token: token("user-1") },
      ]);
    } finally {
      console.warn = originalWarn;
    }
  });

  it("notifies onLoadError, console.warn, and shows a clear message when SSO fails with client-token/invalid", async () => {
    const warn = mock((..._messages: unknown[]) => {});
    const originalWarn = console.warn;
    console.warn = warn;
    try {
      const badToken = token("user-1");
      const api = serve({
        "POST /sessions/sso": () => refuse("client-token/invalid", 401),
        "GET /posts": () => page([]),
      });
      const loadErrors: Array<{ code: string; status?: number }> = [];
      const element = mountElement(
        api,
        { token: badToken },
        {
          messages: {
            ...messages,
            "client-token/invalid": "msg:client-token-invalid",
          },
        },
      );
      element.addEventListener("calmlens-load-error", (event) =>
        loadErrors.push(event.detail as { code: string; status?: number }),
      );

      const alert = await within(element).findByRole("alert");
      expect(alert.textContent).toBe("msg:client-token-invalid");
      expect(loadErrors).toHaveLength(1);
      expect(loadErrors[0]).toMatchObject({ code: "client-token/invalid", status: 401 });
      expect(warn).toHaveBeenCalledTimes(1);
      const logged = String(warn.mock.calls[0]?.[0]);
      expect(logged).toContain("client-token/invalid");
      expect(logged).not.toContain(badToken);
    } finally {
      console.warn = originalWarn;
    }
  });

  it("asks getToken for a token when the reader presses Sign in", async () => {
    const getToken = mock(async () => (getToken.mock.calls.length > 1 ? token("user-1") : null));
    const api = serve({
      "POST /sessions/sso": () => session(),
      "GET /posts": () => page([], null, [{}, { signIn: { sso: true, email: false } }]),
    });
    const element = mountElement(api, {}, { getToken });
    fireEvent.click(await within(element).findByRole("button", { name: "msg:sign-in" }));
    await within(element).findByRole("textbox", { name: "msg:composer" });
    expect(api.find("POST /sessions/sso")).toHaveLength(1);
  });

  it("asks the page to sign the reader in when the project has only its own sign-in", async () => {
    const api = serve({
      "GET /posts": () => page([], null, [{}, { signIn: { sso: true, email: false } }]),
    });
    const element = mountElement(api);
    const requested = mock();
    element.addEventListener("calmlens-sign-in-request", requested);
    fireEvent.click(await within(element).findByRole("button", { name: "msg:sign-in" }));
    expect(requested).toHaveBeenCalledTimes(1);
  });

  it("signs in by email code with a token from the CDN's human check", async () => {
    const api = serve({
      "GET /posts": () => page([]),
      "POST /sessions/email-code": () => ({}),
      "POST /sessions/email": () => session("Ada", "athr_ada"),
    });
    const element = mountElement(api, { "cdn-base-url": "https://cdn.test/v1" });
    fireEvent.click(await within(element).findByRole("button", { name: "msg:sign-in" }));
    const email = await within(element).findByRole("textbox", { name: "msg:email" });
    expect(document.activeElement).toBe(email);
    fireEvent.input(email, { target: { value: "ada@example.com" } });

    // The check runs in the CDN's page, which sends its token to this page's origin only.
    const frame = within(element).getByTitle("msg:human-check") as HTMLIFrameElement;
    const src = new URL(frame.src);
    expect(`${src.origin}${src.pathname}`).toBe("https://cdn.test/v1/embed/human-check");
    expect(src.searchParams.get("origin")).toBe(location.origin);
    const answer = (token: string, origin: string, source: Window | null) =>
      dispatchEvent(
        new MessageEvent("message", {
          data: { calmlensHumanCheck: 1, type: "token", token },
          origin,
          source,
        }),
      );
    answer("human-ok", "https://cdn.test", frame.contentWindow);
    // Messages from another origin, or from anything but the frame, are ignored.
    answer("forged-origin", "https://evil.test", frame.contentWindow);
    answer("forged-source", "https://cdn.test", window);

    fireEvent.click(within(element).getByRole("button", { name: "msg:send-code" }));
    const code = await within(element).findByRole("textbox", { name: "msg:code" });
    const sent = api.find("POST /sessions/email-code")[0];
    expect(sent?.body).toEqual({ email: "ada@example.com" });
    expect(sent?.headers["x-turnstile-token"]).toBe("human-ok");

    fireEvent.input(code, { target: { value: "123456" } });
    fireEvent.input(within(element).getByRole("textbox", { name: "msg:name" }), {
      target: { value: "Ada" },
    });
    fireEvent.click(within(element).getByRole("button", { name: "msg:verify" }));
    await within(element).findByRole("textbox", { name: "msg:composer" });
    expect(api.find("POST /sessions/email")[0]?.body).toEqual({
      email: "ada@example.com",
      code: "123456",
      name: "Ada",
    });
    expect(JSON.parse(localStorage.getItem(`calmlens-comments:${PROJECT}`) ?? "{}").session).toBe(
      "clas_Ada",
    );
  });

  it("runs the human check on CalmLens's CDN, whichever host served the page or the script", async () => {
    const api = serve({ "GET /posts": () => page([]) });
    const element = mountElement(api);
    fireEvent.click(await within(element).findByRole("button", { name: "msg:sign-in" }));
    await within(element).findByRole("textbox", { name: "msg:email" });
    const frame = within(element).getByTitle("msg:human-check") as HTMLIFrameElement;
    const src = new URL(frame.src);
    expect(`${src.origin}${src.pathname}`).toBe("https://cdn.calmlens.com/v1/embed/human-check");
  });

  it("sends no token when the CDN's human check isn't required, as in local development", async () => {
    const api = serve({
      "GET /posts": () => page([]),
      "POST /sessions/email-code": () => ({}),
    });
    const element = mountElement(api, { "cdn-base-url": "https://cdn.test/v1" });
    fireEvent.click(await within(element).findByRole("button", { name: "msg:sign-in" }));
    const email = await within(element).findByRole("textbox", { name: "msg:email" });
    fireEvent.input(email, { target: { value: "ada@example.com" } });
    const frame = within(element).getByTitle("msg:human-check") as HTMLIFrameElement;
    dispatchEvent(
      new MessageEvent("message", {
        data: { calmlensHumanCheck: 1, type: "not-required" },
        origin: "https://cdn.test",
        source: frame.contentWindow,
      }),
    );
    fireEvent.click(within(element).getByRole("button", { name: "msg:send-code" }));
    await within(element).findByRole("textbox", { name: "msg:code" });
    const sent = api.find("POST /sessions/email-code")[0];
    expect(sent?.body).toEqual({ email: "ada@example.com" });
    expect(sent?.headers["x-turnstile-token"]).toBeUndefined();
  });

  it("shows signInHumanCheckPrompt on the email sign-in form while Turnstile runs or asks to interact", async () => {
    const api = serve({
      "GET /posts": () => page([]),
      "POST /sessions/email-code": () => ({}),
    });
    const element = mountElement(api, { "cdn-base-url": "https://cdn.test/v1" });
    fireEvent.click(await within(element).findByRole("button", { name: "msg:sign-in" }));
    const email = await within(element).findByRole("textbox", { name: "msg:email" });
    fireEvent.input(email, { target: { value: "ada@example.com" } });
    expect(within(element).queryByText("msg:sign-in-human-check-prompt")).toBeNull();

    const frame = within(element).getByTitle("msg:human-check") as HTMLIFrameElement;
    // Interactive Turnstile prompt appears and is announced when Cloudflare requests interaction.
    dispatchEvent(
      new MessageEvent("message", {
        data: { calmlensHumanCheck: 1, type: "interactive" },
        origin: "https://cdn.test",
        source: frame.contentWindow,
      }),
    );
    await within(element).findByText("msg:sign-in-human-check-prompt");
    await waitFor(() =>
      expect(within(element).getByRole("status").textContent).toBe(
        "msg:sign-in-human-check-prompt",
      ),
    );

    // Submitting while waiting on Turnstile keeps the prompt visible instead of only a blank spinner.
    fireEvent.click(within(element).getByRole("button", { name: "msg:send-code" }));
    const form = email.closest("form")!;
    expect(within(form).getByText("msg:sign-in-human-check-prompt")).toBeTruthy();

    dispatchEvent(
      new MessageEvent("message", {
        data: { calmlensHumanCheck: 1, type: "token", token: "human-ok" },
        origin: "https://cdn.test",
        source: frame.contentWindow,
      }),
    );
    await within(element).findByRole("textbox", { name: "msg:code" });
    expect(
      within(element.querySelector("form")!).queryByText("msg:sign-in-human-check-prompt"),
    ).toBeNull();
  });

  it("lets a reader jump straight to the code step via I already have a code after validating email", async () => {
    const api = serve({
      "GET /posts": () => page([]),
      "POST /sessions/email": ({ body }) => {
        expect(body).toEqual({ email: "ada@example.com", code: "123456" });
        return session("Ada", "athr_ada");
      },
    });
    const element = mountElement(api);
    fireEvent.click(await within(element).findByRole("button", { name: "msg:sign-in" }));
    fireEvent.click(await within(element).findByRole("button", { name: "msg:have-code" }));
    expect(await within(element).findByRole("alert")).toBeTruthy();
    expect(within(element).queryByRole("textbox", { name: "msg:code" })).toBeNull();

    const email = within(element).getByRole("textbox", { name: "msg:email" });
    fireEvent.input(email, { target: { value: "ada@example.com" } });
    fireEvent.click(within(element).getByRole("button", { name: "msg:have-code" }));

    const code = await within(element).findByRole("textbox", { name: "msg:code" });
    expect(within(element).getByText("msg:code-prompt ada@example.com")).toBeTruthy();
    expect(api.find("POST /sessions/email-code")).toHaveLength(0);

    fireEvent.input(code, { target: { value: "123456" } });
    fireEvent.click(within(element).getByRole("button", { name: "msg:verify" }));
    await within(element).findByRole("textbox", { name: "msg:composer" });
    expect(api.find("POST /sessions/email")).toHaveLength(1);
  });

  it("keeps I already have a code enabled during Turnstile and ignores pending sendCode resolution", async () => {
    let resolveEmailCode!: () => void;
    const api = serve({
      "GET /posts": () => page([]),
      "POST /sessions/email-code": () =>
        new Promise<void>((resolve) => {
          resolveEmailCode = resolve;
        }),
      "POST /sessions/email": ({ body }) => {
        expect(body).toEqual({ email: "ada@example.com", code: "654321" });
        return session("Ada", "athr_ada");
      },
    });
    const element = mountElement(api, { "cdn-base-url": "https://cdn.test/v1" });
    fireEvent.click(await within(element).findByRole("button", { name: "msg:sign-in" }));
    const email = await within(element).findByRole("textbox", { name: "msg:email" });
    fireEvent.input(email, { target: { value: "ada@example.com" } });

    const frame = within(element).getByTitle("msg:human-check") as HTMLIFrameElement;
    dispatchEvent(
      new MessageEvent("message", {
        data: { calmlensHumanCheck: 1, type: "interactive" },
        origin: "https://cdn.test",
        source: frame.contentWindow,
      }),
    );
    await within(element).findByText("msg:sign-in-human-check-prompt");

    // Start sendCode (which waits on Turnstile). "I already have a code" must stay enabled.
    fireEvent.click(within(element).getByRole("button", { name: "msg:send-code" }));
    const haveCodeButton = within(element).getByRole("button", {
      name: "msg:have-code",
    }) as HTMLButtonElement;
    expect(haveCodeButton.disabled).toBe(false);

    // Click "I already have a code" while Turnstile is still pending.
    fireEvent.click(haveCodeButton);
    const code = (await within(element).findByRole("textbox", {
      name: "msg:code",
    })) as HTMLInputElement;
    expect(within(element).getByText("msg:code-prompt ada@example.com")).toBeTruthy();
    const verify = within(element).getByRole("button", { name: "msg:verify" }) as HTMLButtonElement;
    expect(verify.disabled).toBe(false);
    expect(api.find("POST /sessions/email-code")).toHaveLength(0);

    // Late Turnstile token after switching to code view is ignored.
    dispatchEvent(
      new MessageEvent("message", {
        data: { calmlensHumanCheck: 1, type: "token", token: "late-token" },
        origin: "https://cdn.test",
        source: frame.contentWindow,
      }),
    );
    expect(api.find("POST /sessions/email-code")).toHaveLength(0);
    expect(within(element).getByRole("textbox", { name: "msg:code" })).toBe(code);
    void resolveEmailCode;

    fireEvent.input(code, { target: { value: "654321" } });
    fireEvent.click(verify);
    await within(element).findByRole("textbox", { name: "msg:composer" });
    expect(api.find("POST /sessions/email")).toHaveLength(1);
  });

  describe("signed in", () => {
    beforeEach(() => {
      localStorage.setItem(`calmlens-comments:${PROJECT}`, JSON.stringify(session()));
    });

    const post = async (element: HTMLElement, text: string, box = "msg:composer") => {
      const field = await within(element).findByRole("textbox", { name: box });
      fireEvent.input(field, { target: { value: text } });
      fireEvent.click(within(field.closest("form")!).getByRole("button", { name: "msg:post" }));
    };

    it("shows a suspended reader a notice with its end in place of the comment box, Reply, and Edit", async () => {
      const until = Date.now() + 60_000;
      const api = serve({
        "GET /posts": () =>
          page([comment("cmt_1", { own: true }), comment("cmt_2", { own: false })], null, [], {
            status: "suspended",
            until,
          }),
      });
      const element = mountElement(api);
      const end = formatDateTime(new Date(until));
      await within(element).findByText(`msg:restricted-until ${end}`);
      expect(api.sent[0]?.headers.authorization).toBe("Bearer clas_Grace");
      expect(within(element).queryByRole("textbox", { name: "msg:composer" })).toBeNull();
      expect(within(element).queryByRole("button", { name: "msg:reply" })).toBeNull();
      expect(within(element).queryByRole("button", { name: "msg:edit" })).toBeNull();
      expect(within(element).getByRole("button", { name: "msg:delete" })).toBeTruthy();
      const other = element.querySelector<HTMLElement>('[data-cl-comment-id="cmt_2"]')!;
      expect(
        (within(other).getByRole("button", { name: /msg:like/ }) as HTMLButtonElement).disabled,
      ).toBe(true);
    });

    it("swaps the comment box for the notice and hides Edit when a post is refused for a ban", async () => {
      const api = serve({
        "GET /posts": () => page([comment("cmt_1", { own: true }), comment("cmt_2")]),
        "POST /posts": () =>
          new Response(
            JSON.stringify({
              code: "author/restricted",
              message: "restricted",
              details: { status: "banned", until: null },
            }),
            { status: 403 },
          ),
      });
      const element = mountElement(api);
      await within(element).findAllByRole("button", { name: "msg:reply" });
      expect(within(element).getByRole("button", { name: "msg:edit" })).toBeTruthy();
      await post(element, "Hello");
      await waitFor(() =>
        expect(within(element).queryByRole("textbox", { name: "msg:composer" })).toBeNull(),
      );
      await waitFor(() =>
        expect(within(element).getByRole("status").textContent).toBe("msg:restricted"),
      );
      expect(within(element).queryByRole("button", { name: "msg:reply" })).toBeNull();
      expect(within(element).queryByRole("button", { name: "msg:edit" })).toBeNull();
      const other = element.querySelector<HTMLElement>('[data-cl-comment-id="cmt_2"]')!;
      expect(
        (within(other).getByRole("button", { name: /msg:like/ }) as HTMLButtonElement).disabled,
      ).toBe(true);
    });

    it("posts a comment, focuses it and announces it", async () => {
      const api = serve({
        "GET /posts": () => page([comment("cmt_1")]),
        "POST /posts": ({ body }) =>
          comment("cmt_new", {
            body: (body as { body: string }).body,
            own: true,
            createdAt: Date.UTC(2026, 11, 2),
          }),
      });
      const posted = mock((_event: CustomEvent<WidgetPost>) => {});
      const element = mountElement(api, {
        url: "https://news.example/a/1842",
        "page-title": "An article",
      });
      element.addEventListener("calmlens-comment-posted", posted);
      await post(element, "  Hello there  ");
      await waitFor(() => expect(articles(element)).toEqual(["cmt_new", "cmt_1"]));
      expect(api.find("POST /posts")[0]?.body).toEqual({
        thread: { key: THREAD, url: "https://news.example/a/1842", title: "An article" },
        body: "Hello there",
      });
      expect(document.activeElement?.getAttribute("data-cl-comment-id")).toBe("cmt_new");
      expect(within(element.parentElement!).getByRole("region", { name: "msg:count 3" })).toBe(
        element,
      );
      expect(within(element).getByRole("textbox", { name: "msg:composer" })).toHaveProperty(
        "value",
        "",
      );
      await waitFor(() =>
        expect(within(element).getByRole("status").textContent).toBe("msg:posted"),
      );
      expect(posted.mock.calls[0]?.[0].detail).toMatchObject({ id: "cmt_new" });
    });

    it("passes the project's human check before posting, then reuses the pass", async () => {
      const PASS = { pass: "clhp_ok", expiresAt: Date.now() + 600_000 };
      let postedCount = 0;
      const api = serve({
        "GET /posts": () => page([]),
        "POST /posts": ({ headers, body }) =>
          headers["x-calmlens-human-pass"] === PASS.pass
            ? comment(`cmt_${(body as { body: string }).body}`, {
                own: true,
                createdAt: Date.UTC(2026, 11, ++postedCount),
              })
            : new Response(
                JSON.stringify({
                  code: "human-check/required",
                  message: "check",
                  details: { mode: "always", action: "discussion-post" },
                }),
                { status: 403 },
              ),
        "POST /human-check": ({ headers }) =>
          headers["x-turnstile-token"] === "human-ok" ? PASS : refuse("turnstile/failed", 403),
      });
      const element = mountElement(api, { "cdn-base-url": "https://cdn.test/v1" });
      await post(element, "first");

      // The check for posting, shown because the project always shows it.
      // It floats over a space under the comment box, with a prompt saying what it's for.
      const frame = (await within(document.body).findByTitle(
        "msg:human-check",
      )) as HTMLIFrameElement;
      expect(within(element).getByText("msg:human-check-prompt")).toBeTruthy();
      const src = new URL(frame.src);
      expect(`${src.origin}${src.pathname}`).toBe("https://cdn.test/v1/embed/human-check");
      expect(src.searchParams.get("action")).toBe("discussion-post");
      expect(src.searchParams.get("appearance")).toBe("always");
      dispatchEvent(
        new MessageEvent("message", {
          data: { calmlensHumanCheck: 1, type: "token", token: "human-ok" },
          origin: "https://cdn.test",
          source: frame.contentWindow,
        }),
      );
      await waitFor(() => expect(articles(element)).toEqual(["cmt_first"]));
      expect(api.find("POST /human-check")[0]?.headers.authorization).toBe("Bearer clas_Grace");
      expect(within(document.body).queryByTitle("msg:human-check")).toBeNull();
      expect(within(element).queryByText("msg:human-check-prompt")).toBeNull();

      // The pass covers the next comment without another check.
      await post(element, "second");
      await waitFor(() => expect(articles(element)).toEqual(["cmt_second", "cmt_first"]));
      expect(api.find("POST /human-check")).toHaveLength(1);
      expect(
        api.find("POST /posts").map((s) => s.headers["x-calmlens-human-pass"] ?? "none"),
      ).toEqual(["none", PASS.pass, PASS.pass]);
    });

    it("runs the check the thread says while the reader writes, so posting isn't refused", async () => {
      const PASS = { pass: "clhp_early", expiresAt: Date.now() + 600_000 };
      const api = serve({
        "GET /posts": () => page([], null, [{}, { humanCheck: "invisible" }]),
        "POST /posts": ({ headers, body }) =>
          headers["x-calmlens-human-pass"] === PASS.pass
            ? comment(`cmt_${(body as { body: string }).body}`, { own: true })
            : refuse("human-check/required", 403),
        "POST /human-check": ({ headers }) =>
          headers["x-turnstile-token"] === "human-early" ? PASS : refuse("turnstile/failed", 403),
      });
      const element = mountElement(api, { "cdn-base-url": "https://cdn.test/v1" });
      const field = await within(element).findByRole("textbox", { name: "msg:composer" });
      fireEvent.input(field, { target: { value: "early" } });

      // Writing starts the check, before anything is posted. It shows nothing unless Cloudflare
      // asks the reader to click.
      const frame = (await within(document.body).findByTitle(
        "msg:human-check",
      )) as HTMLIFrameElement;
      expect(within(element).queryByText("msg:human-check-prompt")).toBeNull();
      expect(new URL(frame.src).searchParams.get("action")).toBe("discussion-post");
      expect(new URL(frame.src).searchParams.get("appearance")).toBe("interaction-only");
      fireEvent.click(within(field.closest("form")!).getByRole("button", { name: "msg:post" }));
      dispatchEvent(
        new MessageEvent("message", {
          data: { calmlensHumanCheck: 1, type: "token", token: "human-early" },
          origin: "https://cdn.test",
          source: frame.contentWindow,
        }),
      );

      await waitFor(() => expect(articles(element)).toEqual(["cmt_early"]));
      expect(api.find("POST /human-check")).toHaveLength(1);
      expect(api.find("POST /posts").map((s) => s.headers["x-calmlens-human-pass"])).toEqual([
        PASS.pass,
      ]);
    });

    it("never starts the check for a session signed in with a token that skips it", async () => {
      localStorage.setItem(
        `calmlens-comments:${PROJECT}`,
        JSON.stringify({ ...session("Test user", "test-user"), skipHumanCheck: true }),
      );
      const api = serve({
        "GET /posts": () => page([], null, [{}, { humanCheck: "always" }]),
        "POST /posts": ({ body }) =>
          comment(`cmt_${(body as { body: string }).body}`, { own: true }),
      });
      const element = mountElement(api, { "cdn-base-url": "https://cdn.test/v1" });
      const field = await within(element).findByRole("textbox", { name: "msg:composer" });
      fireEvent.input(field, { target: { value: "automated" } });
      expect(within(document.body).queryByTitle("msg:human-check")).toBeNull();
      fireEvent.click(within(field.closest("form")!).getByRole("button", { name: "msg:post" }));
      await waitFor(() => expect(articles(element)).toEqual(["cmt_automated"]));
      expect(api.find("POST /human-check")).toHaveLength(0);
    });

    it("surfaces a waiting state and lets the reader cancel or handle a timeout during composer human check", async () => {
      const api = serve({
        "GET /posts": () => page([], null, [{}, { humanCheck: "invisible" }]),
        "POST /posts": () =>
          new Response(
            JSON.stringify({
              code: "human-check/required",
              message: "check",
              details: { mode: "invisible", action: "discussion-post" },
            }),
            { status: 403 },
          ),
      });
      const element = mountElement(api, { "cdn-base-url": "https://cdn.test/v1" });
      const field = (await within(element).findByRole("textbox", {
        name: "msg:composer",
      })) as HTMLTextAreaElement;
      fireEvent.input(field, { target: { value: "Hello" } });
      await within(document.body).findByTitle("msg:human-check");

      fireEvent.click(within(field.closest("form")!).getByRole("button", { name: "msg:post" }));
      await within(element).findByText("msg:human-check-waiting");
      const cancel = within(element).getByRole("button", { name: "Cancel" }) as HTMLButtonElement;
      expect(cancel.disabled).toBe(false);
      fireEvent.click(cancel);
      await waitFor(() =>
        expect(within(element).queryByText("msg:human-check-waiting")).toBeNull(),
      );
      expect(api.find("POST /posts")).toHaveLength(0);
      expect(within(element).queryByRole("alert")).toBeNull();

      // Re-submit after a Turnstile timeout message fails cleanly instead of hanging.
      fireEvent.click(within(field.closest("form")!).getByRole("button", { name: "msg:post" }));
      await within(element).findByText("msg:human-check-waiting");
      const nextFrame = (await within(document.body).findByTitle(
        "msg:human-check",
      )) as HTMLIFrameElement;
      dispatchEvent(
        new MessageEvent("message", {
          data: { calmlensHumanCheck: 1, type: "timeout" },
          origin: "https://cdn.test",
          source: nextFrame.contentWindow,
        }),
      );
      await waitFor(() => expect(api.find("POST /posts")).toHaveLength(1));
      await within(element).findByRole("alert");
    });

    it("toggles reply-email notifications in the account menu when email is present", async () => {
      localStorage.setItem(
        `calmlens-comments:${PROJECT}`,
        JSON.stringify({
          ...session("Ada", "athr_ada"),
          author: {
            ...session("Ada", "athr_ada").author,
            email: "ada@example.com",
            replyEmails: true,
          },
        }),
      );
      let failNext = false;
      const api = serve({
        "GET /posts": () => page([]),
        "PATCH /me": ({ body }) => {
          if (failNext) return refuse("server/internal-error", 500);
          return {
            ...session("Ada", "athr_ada").author,
            email: "ada@example.com",
            replyEmails: (body as { replyEmails: boolean }).replyEmails,
          };
        },
      });
      const element = mountElement(api);
      fireEvent.click(await within(element).findByRole("button", { name: "msg:account" }));
      const toggle = within(element).getByRole("switch", {
        name: "msg:reply-emails",
      }) as HTMLInputElement;
      expect(toggle.checked).toBe(true);

      fireEvent.click(toggle);
      await waitFor(() => expect(api.find("PATCH /me")).toHaveLength(1));
      expect(api.find("PATCH /me")[0]?.body).toEqual({ replyEmails: false });
      await waitFor(() => expect(toggle.checked).toBe(false));

      failNext = true;
      fireEvent.click(toggle);
      await waitFor(() => expect(api.find("PATCH /me")).toHaveLength(2));
      await within(element).findByRole("alert");
      expect(toggle.checked).toBe(false);
    });

    it("counts a posted comment once when its live messages arrive before the reply", async () => {
      const api = serve({
        "GET /posts": () => page([comment("cmt_1")]),
        "POST /posts": () => {
          // Live copies go to every reader, so they don't say whose comment it is.
          const createdAt = Date.UTC(2026, 11, 2);
          FakeSocket.latest!.send({
            type: "post",
            post: comment("cmt_new", { own: false, createdAt }),
          });
          FakeSocket.latest!.send({ type: "count", postCount: 3 });
          return comment("cmt_new", { own: true, createdAt });
        },
      });
      const element = mountElement(api);
      await post(element, "Hello there");
      await waitFor(() => expect(articles(element)).toEqual(["cmt_new", "cmt_1"]));
      await waitFor(() =>
        expect(within(element).getByRole("status").textContent).toBe("msg:posted"),
      );
      expect(within(element.parentElement!).getByRole("region", { name: "msg:count 3" })).toBe(
        element,
      );
      // The reply says it's the reader's own, so they can edit it at once.
      const mine = element.querySelector<HTMLElement>('[data-cl-comment-id="cmt_new"]')!;
      expect(within(mine).getByRole("button", { name: "msg:edit" })).toBeInstanceOf(HTMLElement);
      expect(within(mine).queryByRole("button", { name: "msg:more-actions" })).toBeNull();
      expect(within(mine).queryByRole("button", { name: "msg:report" })).toBeNull();
    });

    it("counts a deleted comment once when its live removal arrives before the reply", async () => {
      const api = serve({
        "GET /posts": () => page([comment("cmt_mine", { own: true }), comment("cmt_1")]),
        "DELETE /posts/cmt_mine": () => {
          FakeSocket.latest!.send({ type: "removed", postId: "cmt_mine" });
          FakeSocket.latest!.send({ type: "count", postCount: 1 });
          return {};
        },
      });
      const element = mountElement(api);
      await waitFor(() => expect(FakeSocket.latest).toBeInstanceOf(FakeSocket));
      fireEvent.click(await within(element).findByRole("button", { name: "msg:delete" }));
      const confirm = within(element).getByRole("group", { name: "msg:delete" });
      fireEvent.click(within(confirm).getByRole("button", { name: "msg:delete" }));
      await waitFor(() => expect(articles(element)).toEqual(["cmt_1"]));
      await waitFor(() => expect(api.find("DELETE /posts/cmt_mine")).toHaveLength(1));
      // The reply has been handled once the comment is gone and focus moved to the heading.
      await waitFor(() => expect(document.activeElement?.tagName).toMatch(/^H\d$/));
      expect(within(element.parentElement!).getByRole("region", { name: "msg:count 1" })).toBe(
        element,
      );
    });

    it("keeps the reader's own comment theirs when a moderator restores it live", async () => {
      const mineComment = comment("cmt_mine", {
        own: true,
        author: author("user-1", "Grace"),
        createdAt: Date.UTC(2026, 11, 2),
      });
      const api = serve({ "GET /posts": () => page([mineComment, comment("cmt_1")]) });
      const element = mountElement(api);
      await waitFor(() => expect(articles(element)).toEqual(["cmt_mine", "cmt_1"]));
      await waitFor(() => expect(FakeSocket.latest).toBeInstanceOf(FakeSocket));
      FakeSocket.latest!.send({ type: "removed", postId: "cmt_mine" });
      await waitFor(() => expect(articles(element)).toEqual(["cmt_1"]));

      // The restored copy goes to every reader, so it doesn't say it's this reader's.
      FakeSocket.latest!.send({ type: "post", post: { ...mineComment, own: false } });
      FakeSocket.latest!.send({
        type: "post",
        post: comment("cmt_other", { createdAt: Date.UTC(2026, 11, 3) }),
      });

      await waitFor(() => expect(articles(element)).toEqual(["cmt_other", "cmt_mine", "cmt_1"]));
      const mine = element.querySelector<HTMLElement>('[data-cl-comment-id="cmt_mine"]')!;
      expect(within(mine).getByRole("button", { name: "msg:edit" })).toBeInstanceOf(HTMLElement);
      expect(within(mine).queryByRole("button", { name: "msg:more-actions" })).toBeNull();
      expect(within(mine).queryByRole("button", { name: "msg:report" })).toBeNull();
      const other = element.querySelector<HTMLElement>('[data-cl-comment-id="cmt_other"]')!;
      expect(within(other).getByRole("button", { name: "msg:more-actions" })).toBeInstanceOf(
        HTMLElement,
      );
      expect(within(other).queryByRole("button", { name: "msg:report" })).toBeNull();
      expect(within(other).queryByRole("button", { name: "msg:edit" })).toBeNull();
    });

    it("keeps the author's own words when their masked comment arrives live, until it is edited", async () => {
      const mine = comment("cmt_mine", { own: true, body: "Well, shit", masked: true });
      const api = serve({ "GET /posts": () => page([mine]) });
      const element = mountElement(api);
      await within(element).findByText("msg:masked-note");
      await waitFor(() => expect(FakeSocket.latest).toBeInstanceOf(FakeSocket));

      // Every reader gets the same message, with the words masked.
      const live = { ...mine, own: false, body: "Well, ****", likes: 2 };
      FakeSocket.latest!.send({ type: "post", post: live });
      await within(element).findByText("2");
      expect(within(element).getByText("Well, shit")).toBeInstanceOf(HTMLElement);

      // An edit from another tab: this one only has its masked text.
      FakeSocket.latest!.send({
        type: "post",
        post: { ...live, body: "Oh, ****", editedAt: Date.UTC(2026, 11, 3) },
      });
      await within(element).findByText("Oh, ****");

      // Without the words it is unmasked for everyone.
      FakeSocket.latest!.send({
        type: "post",
        post: { ...live, body: "Oh, well", masked: undefined, editedAt: Date.UTC(2026, 11, 4) },
      });
      await within(element).findByText("Oh, well");
      expect(within(element).queryByText("msg:masked-note")).toBeNull();
    });

    it("sends the page URL and title in the form the API accepts", async () => {
      const api = serve({
        "GET /posts": () => page([]),
        "POST /posts": () => comment("cmt_new", { own: true }),
      });
      const element = mountElement(api, { url: "/a/1842", "page-title": `  ${"t".repeat(310)}` });
      await post(element, "First");
      await waitFor(() => expect(articles(element)).toEqual(["cmt_new"]));
      expect(api.find("POST /posts")[0]?.body).toEqual({
        thread: { key: THREAD, url: "http://localhost/a/1842", title: "t".repeat(300) },
        body: "First",
      });

      element.setAttribute("url", "javascript:alert(1)");
      element.setAttribute("page-title", "   ");
      await post(element, "Second");
      await waitFor(() => expect(api.find("POST /posts")).toHaveLength(2));
      expect(api.find("POST /posts")[1]?.body).toEqual({
        thread: { key: THREAD },
        body: "Second",
      });
    });

    it("shows its author a pending note and a limited chip", async () => {
      let status: WidgetPost["status"] = "pending";
      const api = serve({
        "GET /posts": () => page([]),
        "POST /posts": () => comment(`cmt_${status}`, { status, own: true }),
      });
      const element = mountElement(api);
      await post(element, "First");
      const pending = await within(element).findByText("msg:pending-note");
      expect(pending.closest("article")?.getAttribute("data-cl-comment-id")).toBe("cmt_pending");
      // Waiting comments aren't counted until they appear.
      expect(within(element.parentElement!).getByRole("region", { name: "msg:count 2" })).toBe(
        element,
      );
      status = "limited";
      await post(element, "Second");
      const limited = await within(element).findByText("msg:limited");
      const article = limited.closest("article");
      expect(article?.getAttribute("data-cl-comment-id")).toBe("cmt_limited");
      expect(limited.getAttribute("title")).toBe("msg:limited-note");
      expect(limited.getAttribute("data-cl-part")).toBe("comment-badge");
      expect(limited.getAttribute("data-cl-tone")).toBe("warning");
      expect(article?.querySelector('[data-cl-part="comment-note"]')).toBeNull();
    });

    it("keeps a refused comment's text and says why", async () => {
      const api = serve({
        "GET /posts": () => page([]),
        "POST /posts": () => comment("cmt_x", { status: "removed", own: true, body: null }),
      });
      const element = mountElement(api);
      await post(element, "Something unkind");
      const alert = await within(element).findByRole("alert");
      expect(alert.textContent).toBe("msg:refused");
      expect(articles(element)).toEqual([]);
      expect(within(element).getByRole("textbox", { name: "msg:composer" })).toHaveProperty(
        "value",
        "Something unkind",
      );
    });

    it("shows flagged removedCategories alongside the refused notice when present", async () => {
      const api = serve({
        "GET /posts": () => page([]),
        "POST /posts": () => ({
          ...comment("cmt_x", { status: "removed", own: true, body: null }),
          removedCategories: ["harassment", "personal-information"],
        }),
      });
      const element = mountElement(api);
      await post(element, "Refused content");
      const alert = await within(element).findByRole("alert");
      expect(alert.textContent).toBe("msg:refused (Harassment, Personal information)");
    });

    it("shows an API refusal's own message", async () => {
      const api = serve({
        "GET /posts": () => page([]),
        "POST /posts": () => refuse("post/rate-limited", 429),
      });
      const element = mountElement(api);
      await post(element, "Again");
      expect((await within(element).findByRole("alert")).textContent).toBe("msg:rate-limited");
    });

    it("replies under a comment", async () => {
      const api = serve({
        "GET /posts": () => page([comment("cmt_1")]),
        "POST /posts": () => comment("cmt_reply", { parentId: "cmt_1", depth: 1, own: true }),
      });
      const element = mountElement(api);
      fireEvent.click(await within(element).findByRole("button", { name: "msg:reply" }));
      await post(element, "Agreed", "msg:reply-to Ada");
      await waitFor(() => expect(articles(element)).toEqual(["cmt_1", "cmt_reply"]));
      expect(api.find("POST /posts")[0]?.body).toMatchObject({ parentId: "cmt_1" });
      expect(within(element).queryByRole("textbox", { name: "msg:reply-to Ada" })).toBeNull();
    });

    it("closes a reply box with Escape and returns focus to its button", async () => {
      const api = serve({ "GET /posts": () => page([comment("cmt_1")]) });
      const element = mountElement(api);
      const reply = await within(element).findByRole("button", { name: "msg:reply" });
      fireEvent.click(reply);
      const box = await within(element).findByRole("textbox", { name: "msg:reply-to Ada" });
      expect(document.activeElement).toBe(box);
      fireEvent.keyDown(box, { key: "Escape" });
      expect(within(element).queryByRole("textbox", { name: "msg:reply-to Ada" })).toBeNull();
      expect(document.activeElement).toBe(
        within(element).getByRole("button", { name: "msg:reply" }),
      );
    });

    it("edits and deletes the reader's own comment", async () => {
      const api = serve({
        "GET /posts": () => page([comment("cmt_mine", { own: true, body: "Frist" })]),
        "PATCH /posts/cmt_mine": ({ body }) =>
          comment("cmt_mine", {
            own: true,
            body: (body as { body: string }).body,
            editedAt: Date.now(),
          }),
        "DELETE /posts/cmt_mine": () => ({}),
      });
      const element = mountElement(api);
      fireEvent.click(await within(element).findByRole("button", { name: "msg:edit" }));
      const field = await within(element).findByRole("textbox", { name: "msg:edit" });
      fireEvent.input(field, { target: { value: "First" } });
      fireEvent.click(within(element).getByRole("button", { name: "msg:save" }));
      await within(element).findByText("First");
      expect(api.find("PATCH /posts/cmt_mine")[0]?.body).toEqual({ body: "First" });

      fireEvent.click(within(element).getByRole("button", { name: "msg:delete" }));
      // Deleting asks first.
      expect(api.find("DELETE /posts/cmt_mine")).toHaveLength(0);
      const confirm = within(element).getByRole("group", { name: "msg:delete" });
      fireEvent.click(within(confirm).getByRole("button", { name: "msg:delete" }));
      await waitFor(() => expect(articles(element)).toEqual([]));
      expect(api.find("DELETE /posts/cmt_mine")).toHaveLength(1);
    });

    it("keeps the comment's text and the open edit when moderation refuses an edit", async () => {
      const api = serve({
        "GET /posts": () => page([comment("cmt_mine", { own: true, body: "Kind words" })]),
        "PATCH /posts/cmt_mine": () => refuse("post/edit-refused", 422),
      });
      const element = mountElement(api);
      fireEvent.click(await within(element).findByRole("button", { name: "msg:edit" }));
      const field = await within(element).findByRole("textbox", { name: "msg:edit" });
      fireEvent.input(field, { target: { value: "Unkind words" } });
      fireEvent.click(within(element).getByRole("button", { name: "msg:save" }));
      expect((await within(element).findByRole("alert")).textContent).toBe("msg:edit-refused");
      expect(within(element).getByRole("textbox", { name: "msg:edit" })).toHaveProperty(
        "value",
        "Unkind words",
      );
      fireEvent.keyDown(within(element).getByRole("textbox", { name: "msg:edit" }), {
        key: "Escape",
      });
      await within(element).findByText("Kind words");
    });

    it("doesn't leave an earlier success standing beside a refused edit", async () => {
      const api = serve({
        "GET /posts": () => page([]),
        "POST /posts": ({ body }) =>
          comment("cmt_new", { body: (body as { body: string }).body, own: true }),
        "PATCH /posts/cmt_new": () => refuse("post/edit-refused", 422),
      });
      const element = mountElement(api);
      await post(element, "Kind words");
      await waitFor(() =>
        expect(within(element).getByRole("status").textContent).toBe("msg:posted"),
      );
      fireEvent.click(await within(element).findByRole("button", { name: "msg:edit" }));
      const field = await within(element).findByRole("textbox", { name: "msg:edit" });
      fireEvent.input(field, { target: { value: "Unkind words" } });
      fireEvent.click(within(element).getByRole("button", { name: "msg:save" }));
      expect((await within(element).findByRole("alert")).textContent).toBe("msg:edit-refused");
      expect(within(element).getByRole("status").textContent).toBe("");
    });

    it("likes and unlikes a comment", async () => {
      const api = serve({
        "GET /posts": () => page([comment("cmt_1", { likes: 2 })]),
        "PUT /posts/cmt_1/like": () => ({ likes: 3, liked: true }),
        "DELETE /posts/cmt_1/like": () => ({ likes: 2, liked: false }),
      });
      const element = mountElement(api);
      const like = await within(element).findByRole("button", { name: /msg:like/ });
      expect(like.getAttribute("aria-pressed")).toBe("false");
      fireEvent.click(like);
      await waitFor(() =>
        expect(
          within(element)
            .getByRole("button", { name: /msg:like/ })
            .getAttribute("aria-pressed"),
        ).toBe("true"),
      );
      expect(within(element).getByRole("button", { name: /msg:like/ }).textContent).toContain("3");
      fireEvent.click(within(element).getByRole("button", { name: /msg:like/ }));
      await waitFor(() => expect(api.find("DELETE /posts/cmt_1/like")).toHaveLength(1));
    });

    it("has no like button when the project turned reactions off", async () => {
      const api = serve({
        "GET /posts": () => page([comment("cmt_1")], null, [{}, { reactions: false }]),
      });
      const element = mountElement(api);
      await within(element).findByRole("button", { name: "msg:reply" });
      expect(within(element).queryByRole("button", { name: /msg:like/ })).toBeNull();
    });

    it("reports a comment with a reason from the overflow actions menu", async () => {
      const api = serve({
        "GET /posts": () => page([comment("cmt_1")]),
        "POST /posts/cmt_1/reports": () => ({}),
      });
      const element = mountElement(api);
      const moreButton = await within(element).findByRole("button", { name: "msg:more-actions" });
      expect(moreButton.getAttribute("aria-expanded")).toBe("false");
      expect(within(element).queryByRole("button", { name: "msg:report" })).toBeNull();

      fireEvent.click(moreButton);
      expect(
        within(element)
          .getByRole("button", { name: "msg:more-actions" })
          .getAttribute("aria-expanded"),
      ).toBe("true");
      fireEvent.click(within(element).getByRole("button", { name: "msg:report" }));
      expect(
        within(element)
          .getByRole("button", { name: "msg:more-actions" })
          .getAttribute("aria-expanded"),
      ).toBe("false");

      const reason = await within(element).findByRole("textbox", {
        name: "Why should a moderator look at this? (optional)",
      });
      fireEvent.input(reason, { target: { value: "Spam" } });
      fireEvent.click(within(element).getByRole("button", { name: "msg:report-send" }));
      await waitFor(() =>
        expect(api.find("POST /posts/cmt_1/reports")[0]?.body).toEqual({ reason: "Spam" }),
      );
    });

    it("closes the comment actions menu on Escape, outside click, or switching menus, and restores focus", async () => {
      const api = serve({
        "GET /posts": () => page([comment("cmt_1"), comment("cmt_2")]),
      });
      const element = mountElement(api);
      const item1 = (await within(element).findAllByRole("article"))[0]!;
      const item2 = within(element).getAllByRole("article")[1]!;
      const toggle1 = within(item1).getByRole("button", { name: "msg:more-actions" });

      // Escape closes the menu and restores focus to its trigger.
      fireEvent.click(toggle1);
      expect(toggle1.getAttribute("aria-expanded")).toBe("true");
      const panel1 = document.getElementById(toggle1.getAttribute("aria-controls")!)!;
      fireEvent.keyDown(within(panel1).getByRole("button", { name: "msg:report" }), {
        key: "Escape",
      });
      expect(
        within(item1)
          .getByRole("button", { name: "msg:more-actions" })
          .getAttribute("aria-expanded"),
      ).toBe("false");
      expect(document.activeElement).toBe(
        within(item1).getByRole("button", { name: "msg:more-actions" }),
      );

      // Opening another comment's menu closes the first; outside click closes the active one.
      fireEvent.click(within(item1).getByRole("button", { name: "msg:more-actions" }));
      fireEvent.click(within(item2).getByRole("button", { name: "msg:more-actions" }));
      expect(
        within(item1)
          .getByRole("button", { name: "msg:more-actions" })
          .getAttribute("aria-expanded"),
      ).toBe("false");
      expect(
        within(item2)
          .getByRole("button", { name: "msg:more-actions" })
          .getAttribute("aria-expanded"),
      ).toBe("true");

      fireEvent.pointerDown(document.body);
      expect(
        within(item2)
          .getByRole("button", { name: "msg:more-actions" })
          .getAttribute("aria-expanded"),
      ).toBe("false");

      // Cancelling the report form returns focus to the more-actions button.
      fireEvent.click(within(item1).getByRole("button", { name: "msg:more-actions" }));
      fireEvent.click(within(item1).getByRole("button", { name: "msg:report" }));
      fireEvent.click(within(item1).getByRole("button", { name: "Cancel" }));
      expect(document.activeElement).toBe(
        within(item1).getByRole("button", { name: "msg:more-actions" }),
      );
    });

    it("closes and reopens the comment box as the thread is closed and reopened live", async () => {
      const api = serve({ "GET /posts": () => page([comment("cmt_1")]) });
      const element = mountElement(api);
      await within(element).findByRole("textbox", { name: "msg:composer" });
      await waitFor(() => expect(FakeSocket.latest).toBeInstanceOf(FakeSocket));
      FakeSocket.latest!.send({ type: "thread", status: "closed" });
      await within(element).findByText("msg:closed");
      expect(within(element).queryByRole("textbox", { name: "msg:composer" })).toBeNull();
      FakeSocket.latest!.send({ type: "thread", status: "open" });
      await within(element).findByRole("textbox", { name: "msg:composer" });
    });

    it("shows no comment box on a closed thread", async () => {
      const api = serve({
        "GET /posts": () => page([comment("cmt_1")], null, [{ status: "closed" }]),
      });
      const element = mountElement(api);
      await within(element).findByText("msg:closed");
      expect(within(element).queryByRole("textbox", { name: "msg:composer" })).toBeNull();
      expect(within(element).queryByRole("button", { name: "msg:reply" })).toBeNull();
    });

    it("signs out when the session has ended", async () => {
      const api = serve({
        "GET /posts": () => page([]),
        "POST /posts": () => refuse("author/session-invalid", 401),
      });
      const element = mountElement(api);
      await post(element, "Hi");
      await within(element).findByRole("button", { name: "msg:sign-in" });
      expect(localStorage.getItem(`calmlens-comments:${PROJECT}`)).toBeNull();
    });

    it("signs out on the server, and stays out on later pages until the reader presses Sign in", async () => {
      const api = serve({
        "GET /posts": () => page([]),
        "DELETE /sessions/current": () => new Response(null, { status: 204 }),
        "POST /sessions/sso": () => session(),
      });
      const element = mountElement(api, { token: token("user-1", { n: "Grace" }) });
      fireEvent.click(await within(element).findByRole("button", { name: "msg:account" }));
      fireEvent.click(within(element).getByRole("button", { name: "msg:sign-out" }));
      await within(element).findByRole("button", { name: "msg:sign-in" });
      await waitFor(() => expect(api.find("DELETE /sessions/current")).toHaveLength(1));
      expect(api.find("DELETE /sessions/current")[0]?.headers.authorization).toBe(
        "Bearer clas_Grace",
      );
      expect(localStorage.getItem(`calmlens-comments:${PROJECT}`)).toBeNull();
      element.remove();

      // The next page still has the project's token, but the reader chose to sign out.
      const next = mountElement(api, { token: token("user-1", { n: "Grace" }) });
      await within(next).findByRole("button", { name: "msg:sign-in" });
      expect(api.find("POST /sessions/sso")).toHaveLength(0);
      expect(localStorage.getItem(`calmlens-comments:${PROJECT}:signed-out`)).toBe("user-1");

      // A different user on the same shared browser auto-signs in and clears the prior flag.
      next.setAttribute("token", token("user-2", { n: "Lin" }));
      await within(next).findByRole("textbox", { name: "msg:composer" });
      expect(api.find("POST /sessions/sso")).toHaveLength(1);
      expect(localStorage.getItem(`calmlens-comments:${PROJECT}:signed-out`)).toBeNull();
      next.remove();

      // Re-test pressing Sign in for the same signed-out author.
      localStorage.setItem(`calmlens-comments:${PROJECT}:signed-out`, "user-1");
      localStorage.removeItem(`calmlens-comments:${PROJECT}`);
      const sameUser = mountElement(api, { token: token("user-1", { n: "Grace" }) });
      await within(sameUser).findByRole("button", { name: "msg:sign-in" });
      expect(api.find("POST /sessions/sso")).toHaveLength(1);
      fireEvent.click(within(sameUser).getByRole("button", { name: "msg:sign-in" }));
      await within(sameUser).findByRole("textbox", { name: "msg:composer" });
      expect(api.find("POST /sessions/sso")).toHaveLength(2);
    });

    it("signs out when the page's getToken says its user signed out, keeping an email reader", async () => {
      const api = serve({
        "GET /posts": () => page([]),
        "DELETE /sessions/current": () => new Response(null, { status: 204 }),
      });
      const getToken = mock(async () => null);
      const element = mountElement(api, {}, { getToken });
      await within(element).findByRole("button", { name: "msg:sign-in" });
      expect(localStorage.getItem(`calmlens-comments:${PROJECT}`)).toBeNull();
      // The session ends on the server too, so the next person on this browser can't use it.
      await waitFor(() => expect(api.find("DELETE /sessions/current")).toHaveLength(1));
      expect(api.find("DELETE /sessions/current")[0]?.headers.authorization).toBe(
        "Bearer clas_Grace",
      );
      // The thread loads without the ended session.
      expect(api.find("GET /posts").at(-1)?.headers.authorization).toBeUndefined();
      element.remove();

      localStorage.setItem(
        `calmlens-comments:${PROJECT}`,
        JSON.stringify(session("Ada", "athr_ada")),
      );
      const emailReader = mountElement(api, {}, { getToken });
      await within(emailReader).findByRole("button", { name: "msg:account" });
      expect(localStorage.getItem(`calmlens-comments:${PROJECT}`)).not.toBeNull();
    });

    it("ignores already-revoked 401 responses on DELETE /sessions/current during coordinated logout", async () => {
      const api = serve({
        "GET /posts": () => page([]),
        "DELETE /sessions/current": () => refuse("author/session-invalid", 401),
      });
      // Direct endSession resolves quietly when the server answers 401.
      const client = new CommentsApi({ projectId: PROJECT, fetch: api.fetch });
      await expect(client.endSession("clas_revoked")).resolves.toBeUndefined();

      // Coordinated logout via getToken returning null handles 401 quietly without an error banner.
      localStorage.setItem(`calmlens-comments:${PROJECT}`, JSON.stringify(session("Grace")));
      const getToken = mock(async () => null);
      const element = mountElement(api, {}, { getToken });
      await within(element).findByRole("button", { name: "msg:sign-in" });
      await waitFor(() => expect(api.find("DELETE /sessions/current")).toHaveLength(2));
      expect(within(element).queryByRole("alert")).toBeNull();
      expect(localStorage.getItem(`calmlens-comments:${PROJECT}`)).toBeNull();
    });

    it("maps usage/free-uploads-exhausted to a clear user-facing error instead of failed", async () => {
      const api = serve({
        "GET /posts": () => page([], null, [{}, { attachmentUploaderId: "upl_attach" }]),
        "POST /sessions/sso": () => session(),
        "POST /post-attachments": () => refuse("usage/free-uploads-exhausted", 403),
      });
      const element = mountElement(api, { token: token("user-1") }, { messages: undefined });
      await within(element).findByRole("textbox");
      const attachInput = element.querySelector<HTMLInputElement>('input[type="file"]')!;
      const image = new File([new Uint8Array(4)], "photo.png", { type: "image/png" });
      Object.defineProperty(attachInput, "files", { value: [image], configurable: true });
      fireEvent.change(attachInput);
      await waitFor(() => expect(api.find("POST /post-attachments")).toHaveLength(1));
      const alert = await within(element).findByRole("alert");
      expect(alert.textContent).not.toContain("Something went wrong");
      expect(alert.textContent).toContain("unavailable");
    });

    it("loads the thread signed out when the saved session has ended, signing in again from the page's token", async () => {
      const api = serve({
        "GET /posts": (sent) =>
          sent.headers.authorization === "Bearer clas_Grace"
            ? refuse("author/session-invalid", 401)
            : page([comment("cmt_1")]),
        "POST /sessions/sso": () => ({ ...session("Grace"), session: "clas_new" }),
      });
      const element = mountElement(api, { token: token("user-1", { n: "Grace" }) });
      await within(element).findByRole("article");
      await within(element).findByRole("textbox", { name: "msg:composer" });
      expect(api.find("POST /sessions/sso")).toHaveLength(1);
      expect(api.find("GET /posts").at(-1)?.headers.authorization).toBe("Bearer clas_new");
    });

    it("loads the thread signed out when an email reader's session has ended", async () => {
      localStorage.setItem(
        `calmlens-comments:${PROJECT}`,
        JSON.stringify(session("Ada", "athr_ada")),
      );
      const api = serve({
        "GET /posts": (sent) =>
          sent.headers.authorization ? refuse("author/session-invalid", 401) : page([]),
      });
      const element = mountElement(api);
      await within(element).findByRole("button", { name: "msg:sign-in" });
      expect(api.find("GET /posts").at(-1)?.headers.authorization).toBeUndefined();
      expect(localStorage.getItem(`calmlens-comments:${PROJECT}`)).toBeNull();
    });

    it("drops the previous reader's Edit and Delete when the page signs in someone else", async () => {
      const api = serve({
        "GET /posts": (sent) =>
          page([comment("cmt_1", { own: sent.headers.authorization === "Bearer clas_Grace" })]),
        "POST /sessions/sso": () => ({
          ...session("Lin", "user-2"),
          author: { ...session("Lin", "user-2").author, authorId: "athr_lin" },
        }),
      });
      const element = mountElement(api, { token: token("user-1", { n: "Grace" }) });
      await within(element).findByRole("button", { name: "msg:edit" });
      element.setAttribute("token", token("user-2", { n: "Lin" }));
      await within(element).findByText("msg:signed-in Lin");
      await waitFor(() =>
        expect(within(element).queryByRole("button", { name: "msg:edit" })).toBeNull(),
      );
      expect(api.find("GET /posts").at(-1)?.headers.authorization).toBe("Bearer clas_Lin");
    });

    it("downloads the commenter's data and deletes their account", async () => {
      const exported = { author: session().author, posts: [], likes: [] };
      const api = serve({
        "GET /posts": () => page([]),
        "GET /me/export": () => exported,
        "DELETE /me": () => ({}),
        "POST /me/sso-profile": () => session().author,
        "POST /sessions/sso": () => session(),
      });
      // The page can still sign the reader in: deleting their account mustn't sign them back in.
      const getToken = mock(async () =>
        token("user-1", { n: `Grace ${getToken.mock.calls.length}` }),
      );
      const created: Blob[] = [];
      const createObjectURL = URL.createObjectURL;
      URL.createObjectURL = (blob: Blob) => {
        created.push(blob);
        return "blob:export";
      };
      const element = mountElement(api, {}, { getToken });
      fireEvent.click(await within(element).findByText("msg:account"));
      fireEvent.click(within(element).getByRole("button", { name: "msg:download" }));
      await waitFor(() => expect(created).toHaveLength(1));
      URL.createObjectURL = createObjectURL;
      expect(JSON.parse(await created[0]!.text())).toEqual(exported);

      fireEvent.click(within(element).getByRole("button", { name: "msg:delete-account" }));
      expect(api.find("DELETE /me")).toHaveLength(0);
      const confirm = within(element).getByRole("group", { name: "msg:delete-account" });
      // The reader signed in through the project, so the confirmation says they stay signed in there.
      expect(within(confirm).getByText("msg:delete-account-confirm-sso")).toBeTruthy();
      fireEvent.click(within(confirm).getByRole("button", { name: "msg:delete-account" }));
      await within(element).findByRole("button", { name: "msg:sign-in" });
      expect(api.find("DELETE /me")).toHaveLength(1);
      expect(localStorage.getItem(`calmlens-comments:${PROJECT}`)).toBeNull();
      expect(api.find("POST /sessions/sso")).toHaveLength(0);
      // Nor does the next page they open.
      const reopened = mountElement(api, {}, { getToken });
      await within(reopened).findByRole("button", { name: "msg:sign-in" });
      expect(api.find("POST /sessions/sso")).toHaveLength(0);
      reopened.remove();
      cleanup = () => element.remove();
      // Pressing Sign in signs them in again, as a new profile.
      fireEvent.click(within(element).getByRole("button", { name: "msg:sign-in" }));
      await within(element).findByRole("textbox", { name: "msg:composer" });
      expect(api.find("POST /sessions/sso")).toHaveLength(1);
    });
  });

  it("opens the account menu as a dropdown that Escape and an outside click close", async () => {
    localStorage.setItem(`calmlens-comments:${PROJECT}`, JSON.stringify(session()));
    const api = serve({ "GET /posts": () => page([]) });
    const element = mountElement(api);
    const toggle = await within(element).findByRole("button", { name: "msg:account" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(element.querySelector('[data-cl-part="comments-account-actions"]')).toBeNull();
    expect(
      within(element).queryByRole("button", { name: "msg:delete-account", hidden: true }),
    ).toBeNull();
    expect(within(element).queryByRole("button", { name: "msg:sign-out" })).toBeNull();

    fireEvent.click(toggle);
    const opened = within(element).getByRole("button", { name: "msg:account" });
    expect(opened.getAttribute("aria-expanded")).toBe("true");
    const panel = document.getElementById(opened.getAttribute("aria-controls")!)!;
    expect(within(panel).getByRole("button", { name: "msg:delete-account" })).toBeTruthy();
    expect(within(panel).getByRole("button", { name: "msg:sign-out" })).toBeTruthy();

    fireEvent.keyDown(within(panel).getByRole("button", { name: "msg:download" }), {
      key: "Escape",
    });
    const closed = within(element).getByRole("button", { name: "msg:account" });
    expect(closed.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(closed);
    expect(element.querySelector('[data-cl-part="comments-account-actions"]')).toBeNull();
    expect(
      within(element).queryByRole("button", { name: "msg:delete-account", hidden: true }),
    ).toBeNull();
    expect(within(element).queryByRole("button", { name: "msg:sign-out" })).toBeNull();

    fireEvent.click(closed);
    expect(element.querySelector('[data-cl-part="comments-account-actions"]')).toBeTruthy();
    fireEvent.pointerDown(document.body);
    expect(
      within(element).getByRole("button", { name: "msg:account" }).getAttribute("aria-expanded"),
    ).toBe("false");
    expect(element.querySelector('[data-cl-part="comments-account-actions"]')).toBeNull();
  });

  describe("the commenter's picture", () => {
    const UPLOADER = "upl_4Kd8Rw2Np6Tq9Xb3Mc7V";
    const PICTURE = "https://cdn.calmlens.com/v1/assets/proj_1/ast_pic/rendered/@avatar";
    const withAvatar = (status: "pending" | "allowed" | "blocked" | null) => ({
      ...session().author,
      avatar: status && {
        assetId: "ast_pic",
        source: "upload" as const,
        status,
        url: status === "allowed" ? PICTURE : null,
      },
    });
    /** The signed-in account bar: its picture is an image, or the commenter's initial. */
    const account = (element: HTMLElement) =>
      within(element).getByText("msg:signed-in Grace").parentElement!;

    /** Picks `file` with the picture row's hidden file input, as the file chooser would. */
    const pickPicture = (element: HTMLElement, file: File) => {
      const settings = within(element).getByRole("group", { name: "msg:avatar" });
      const input = settings.querySelector<HTMLInputElement>('input[type="file"]')!;
      Object.defineProperty(input, "files", { value: [file], configurable: true });
      fireEvent.change(input);
    };

    it("uploads a picked picture through the project's avatar uploader, shows the initial while it's checked and the picture once allowed", async () => {
      localStorage.setItem(`calmlens-comments:${PROJECT}`, JSON.stringify(session()));
      const api = serve({
        "GET /posts": () => page([], null, [{}, { avatarUploaderId: UPLOADER }]),
        "POST /me/avatar/token": () => ({
          token: mockUploadToken(UPLOADER),
          uploaderId: UPLOADER,
          expiresAt: EXPIRES,
        }),
        "PUT /me/avatar": () => withAvatar("pending"),
        "GET /me": () => withAvatar("allowed"),
      });
      const clients: MockCalmLensAppClient[] = [];
      const element = mountElement(
        api,
        {},
        {
          createUploadClient: (options) => {
            const client = new MockCalmLensAppClient({
              ...options,
              mockOptions: { moderate: () => "allowed", uploader: { access: "token" } },
            });
            clients.push(client);
            return client;
          },
        },
      );
      fireEvent.click(await within(element).findByText("msg:account"));
      // The picture row offers a button, not a dropzone, and picking a file starts the upload.
      expect(within(element).getByRole("button", { name: "msg:avatar-change" })).not.toBeNull();
      pickPicture(element, new File(["picture"], "me.png", { type: "image/png" }));

      await within(element).findByText("msg:avatar-pending");
      expect(api.find("POST /me/avatar/token")).toHaveLength(1);
      const uploaded = await clients[0]!.server.assets.list();
      expect(uploaded.items).toHaveLength(1);
      expect(api.find("PUT /me/avatar")[0]?.body).toEqual({ assetId: uploaded.items[0]!.id });
      expect(account(element).querySelector("img")).toBeNull();
      expect(within(account(element)).getAllByText("G").length).toBeGreaterThan(0);

      await waitFor(
        () => expect(account(element).querySelector("img")?.getAttribute("src")).toBe(PICTURE),
        { timeout: 5000 },
      );
      expect(within(element).queryByText("msg:avatar-pending")).toBeNull();
    }, 10_000);

    it("says a picked picture moderation refused can't be used, without saving it", async () => {
      localStorage.setItem(`calmlens-comments:${PROJECT}`, JSON.stringify(session()));
      const api = serve({
        "GET /posts": () => page([], null, [{}, { avatarUploaderId: UPLOADER }]),
        "POST /me/avatar/token": () => ({
          token: mockUploadToken(UPLOADER),
          uploaderId: UPLOADER,
          expiresAt: EXPIRES,
        }),
      });
      const element = mountElement(
        api,
        {},
        {
          createUploadClient: (options) =>
            new MockCalmLensAppClient({
              ...options,
              mockOptions: { moderate: () => "blocked", uploader: { access: "token" } },
            }),
        },
      );
      fireEvent.click(await within(element).findByText("msg:account"));
      pickPicture(element, new File(["picture"], "me.png", { type: "image/png" }));

      await within(element).findByText("msg:avatar-blocked");
      expect(api.find("PUT /me/avatar")).toHaveLength(0);
      expect(within(element).getByRole("button", { name: "msg:avatar-change" })).toHaveProperty(
        "disabled",
        false,
      );
    });

    it("keeps the initial for a blocked picture and removes the picture on request", async () => {
      localStorage.setItem(
        `calmlens-comments:${PROJECT}`,
        JSON.stringify({ ...session(), author: withAvatar("blocked") }),
      );
      const api = serve({
        "GET /posts": () => page([], null, [{}, { avatarUploaderId: UPLOADER }]),
        "DELETE /me/avatar": () => withAvatar(null),
      });
      const element = mountElement(api);
      fireEvent.click(await within(element).findByText("msg:account"));
      await within(element).findByText("msg:avatar-blocked");
      expect(account(element).querySelector("img")).toBeNull();

      fireEvent.click(within(element).getByRole("button", { name: "msg:avatar-remove" }));
      await waitFor(() => expect(within(element).queryByText("msg:avatar-blocked")).toBeNull());
      expect(api.find("DELETE /me/avatar")).toHaveLength(1);
      expect(within(element).queryByRole("button", { name: "msg:avatar-remove" })).toBeNull();
    });

    it("offers no picture upload when the project doesn't allow it", async () => {
      localStorage.setItem(`calmlens-comments:${PROJECT}`, JSON.stringify(session()));
      const api = serve({ "GET /posts": () => page([]) });
      const element = mountElement(api);
      fireEvent.click(await within(element).findByText("msg:account"));
      expect(within(element).queryByRole("group", { name: "msg:avatar" })).toBeNull();
    });
  });

  describe("comment attachments", () => {
    const UPLOADER = "upl_7Nm3Qp5Rt8Vx2Zc6Kb4W";
    const pickFiles = (container: HTMLElement, files: File[]) => {
      const form = within(container).getByRole("form", { name: "msg:composer" });
      const input = form.querySelector<HTMLInputElement>('input[type="file"]')!;
      Object.defineProperty(input, "files", { value: files, configurable: true });
      fireEvent.change(input);
    };

    it("renders image and video attachments with previewUrl, test ids and accessible labels", async () => {
      const api = serve({
        "GET /posts": () =>
          page([
            comment("cmt_1", {
              attachments: [
                {
                  assetId: "asset_picture",
                  type: "image",
                  url: "https://cdn.calmlens.test/v1/assets/proj_ui/asset_picture/rendered",
                  previewUrl: "https://cdn.calmlens.test/v1/assets/proj_ui/asset_picture/preview",
                },
                {
                  assetId: "asset_video",
                  type: "video",
                  url: "https://cdn.calmlens.test/v1/assets/proj_ui/asset_video/rendered",
                  previewUrl: "https://cdn.calmlens.test/v1/assets/proj_ui/asset_video/preview",
                },
              ],
            }),
          ]),
      });
      const element = mountElement(api);
      await waitFor(() => expect(articles(element)).toEqual(["cmt_1"]));

      const pictureLink = within(element).getByTestId("comment.cmt_1.attachment.asset_picture");
      expect(pictureLink.tagName).toBe("A");
      expect(pictureLink.getAttribute("href")).toBe(
        "https://cdn.calmlens.test/v1/assets/proj_ui/asset_picture/rendered",
      );
      const img = within(pictureLink).getByAltText("msg:attachment-image");
      expect(img.getAttribute("src")).toBe(
        "https://cdn.calmlens.test/v1/assets/proj_ui/asset_picture/preview",
      );

      const video = within(element).getByTestId("comment.cmt_1.attachment.asset_video");
      expect(video.tagName).toBe("VIDEO");
      expect(video.getAttribute("aria-label")).toBe("msg:attachment-video");
      expect(video.getAttribute("src")).toBe(
        "https://cdn.calmlens.test/v1/assets/proj_ui/asset_video/rendered",
      );
      expect(video.getAttribute("poster")).toBe(
        "https://cdn.calmlens.test/v1/assets/proj_ui/asset_video/preview",
      );
    });

    it("hides the attach button when attachmentUploaderId is null and shows it when set", async () => {
      localStorage.setItem(`calmlens-comments:${PROJECT}`, JSON.stringify(session()));
      const withoutAttachments = mountElement(serve({ "GET /posts": () => page([]) }));
      await within(withoutAttachments).findByRole("textbox", { name: "msg:composer" });
      expect(within(withoutAttachments).queryByRole("button", { name: "msg:attach" })).toBeNull();
      withoutAttachments.remove();

      const withAttachments = mountElement(
        serve({ "GET /posts": () => page([], null, [{}, { attachmentUploaderId: UPLOADER }]) }),
      );
      await within(withAttachments).findByRole("button", { name: "msg:attach" });
    });

    it("starts a bundle, uploads attachments, lets the reader remove one, and posts with bundleId", async () => {
      localStorage.setItem(`calmlens-comments:${PROJECT}`, JSON.stringify(session()));
      const api = serve({
        "GET /posts": () => page([], null, [{}, { attachmentUploaderId: UPLOADER }]),
        "POST /post-attachments": () => ({
          bundleId: "asset_bundle_1",
          uploaderId: UPLOADER,
          tokens: [1, 2, 3, 4].map(() => mockUploadToken(UPLOADER)),
          expiresAt: EXPIRES,
        }),
        "POST /posts": ({ body }) =>
          comment("cmt_attached", {
            body: (body as { body: string }).body,
            own: true,
            status: "pending",
            attachments: [
              {
                assetId: "asset_pic_1",
                type: "image",
                url: "https://cdn.calmlens.test/v1/assets/proj_1/asset_pic_1/rendered",
                previewUrl: "https://cdn.calmlens.test/v1/assets/proj_1/asset_pic_1/preview",
              },
            ],
          }),
      });
      const clients: MockCalmLensAppClient[] = [];
      const element = mountElement(
        api,
        {},
        {
          createUploadClient: (options) => {
            const client = new MockCalmLensAppClient({
              ...options,
              mockOptions: { moderate: () => "allowed", uploader: { access: "token" } },
            });
            clients.push(client);
            return client;
          },
        },
      );
      await within(element).findByRole("form", { name: "msg:composer" });
      const pic = new File(["png"], "photo.png", { type: "image/png" });
      const clip = new File(["mp4"], "clip.mp4", { type: "video/mp4" });
      pickFiles(element, [pic, clip]);

      await within(element).findByText("photo.png");
      await within(element).findByText("clip.mp4");
      await waitFor(() =>
        expect(element.querySelectorAll('li[data-cl-stage="complete"]')).toHaveLength(2),
      );
      expect(api.find("POST /post-attachments")).toHaveLength(1);
      expect(clients).toHaveLength(2);
      expect(await clients[0]!.server.assets.list()).toMatchObject({ items: [expect.anything()] });
      expect(await clients[1]!.server.assets.list()).toMatchObject({ items: [expect.anything()] });

      // Remove one attachment before posting.
      fireEvent.click(
        within(element).getByRole("button", { name: "msg:attachment-remove clip.mp4" }),
      );
      await waitFor(() => expect(within(element).queryByText("clip.mp4")).toBeNull());

      fireEvent.input(within(element).getByRole("textbox", { name: "msg:composer" }), {
        target: { value: "See attached" },
      });
      fireEvent.click(within(element).getByRole("button", { name: "msg:post" }));

      await waitFor(() => expect(articles(element)).toEqual(["cmt_attached"]));
      expect(api.find("POST /posts")[0]?.body).toEqual({
        thread: { key: THREAD },
        body: "See attached",
        bundleId: "asset_bundle_1",
      });
      expect(within(element).queryByText("photo.png")).toBeNull();
      expect(
        within(element).getByTestId("comment.cmt_attached.attachment.asset_pic_1"),
      ).not.toBeNull();
    });

    it("waits for an in-flight attachment upload before posting", async () => {
      localStorage.setItem(`calmlens-comments:${PROJECT}`, JSON.stringify(session()));
      let releaseUpload!: () => void;
      const uploadHeld = new Promise<void>((resolve) => {
        releaseUpload = resolve;
      });
      const api = serve({
        "GET /posts": () => page([], null, [{}, { attachmentUploaderId: UPLOADER }]),
        "POST /post-attachments": () => ({
          bundleId: "asset_bundle_wait",
          uploaderId: UPLOADER,
          tokens: [1, 2, 3, 4].map(() => mockUploadToken(UPLOADER)),
          expiresAt: EXPIRES,
        }),
        "POST /posts": ({ body }) =>
          comment("cmt_waited", { body: (body as { body: string }).body, own: true }),
      });
      const element = mountElement(
        api,
        {},
        {
          createUploadClient: () => ({
            assets: {
              create: async () => {
                await uploadHeld;
                return {
                  id: "ast_delayed",
                  classification: { status: "completed", moderation: { decision: "allowed" } },
                } as never;
              },
              retrieve: async () => ({}) as never,
            },
          }),
        },
      );
      await within(element).findByRole("form", { name: "msg:composer" });
      pickFiles(element, [new File(["png"], "slow.png", { type: "image/png" })]);
      await within(element).findByText("msg:attachment-uploading");

      fireEvent.input(within(element).getByRole("textbox", { name: "msg:composer" }), {
        target: { value: "Wait for it" },
      });
      fireEvent.click(within(element).getByRole("button", { name: "msg:post" }));
      expect(api.find("POST /posts")).toHaveLength(0);

      releaseUpload();
      await waitFor(() => expect(articles(element)).toEqual(["cmt_waited"]));
      expect(api.find("POST /posts")[0]?.body).toEqual({
        thread: { key: THREAD },
        body: "Wait for it",
        bundleId: "asset_bundle_wait",
      });
    });

    it("enforces the project limit from the upload tokens and shows comment-attachments/disabled", async () => {
      localStorage.setItem(`calmlens-comments:${PROJECT}`, JSON.stringify(session()));
      const api = serve({
        "GET /posts": () => page([], null, [{}, { attachmentUploaderId: UPLOADER }]),
        "POST /post-attachments": () => ({
          bundleId: "asset_bundle_full",
          uploaderId: UPLOADER,
          tokens: [1, 2].map(() => mockUploadToken(UPLOADER)),
          expiresAt: EXPIRES,
        }),
      });
      const element = mountElement(
        api,
        {},
        {
          createUploadClient: (options) =>
            new MockCalmLensAppClient({
              ...options,
              mockOptions: { moderate: () => "allowed", uploader: { access: "token" } },
            }),
        },
      );
      await within(element).findByRole("form", { name: "msg:composer" });
      const three = [1, 2, 3].map((n) => new File([`p${n}`], `p${n}.png`, { type: "image/png" }));
      pickFiles(element, three);

      await within(element).findByText("msg:attachments-too-many");
      await waitFor(() =>
        expect(element.querySelectorAll('li[data-cl-stage="complete"]')).toHaveLength(2),
      );
      expect(within(element).queryByText("p3.png")).toBeNull();
      expect(within(element).queryByRole("button", { name: "msg:attach" })).toBeNull();
      element.remove();

      const disabledApi = serve({
        "GET /posts": () => page([], null, [{}, { attachmentUploaderId: UPLOADER }]),
        "POST /post-attachments": () => refuse("post-attachments/disabled", 403),
      });
      const disabledElement = mountElement(disabledApi);
      await within(disabledElement).findByRole("form", {
        name: "msg:composer",
      });
      pickFiles(disabledElement, [new File(["png"], "one.png", { type: "image/png" })]);
      await within(disabledElement).findByText("msg:attachments-disabled");
    });

    it("drops a stale bundle on comment-attachments/not-found and attaches in a reply composer", async () => {
      localStorage.setItem(`calmlens-comments:${PROJECT}`, JSON.stringify(session()));
      let postCalls = 0;
      const api = serve({
        "GET /posts": () =>
          page([comment("cmt_parent")], null, [{}, { attachmentUploaderId: UPLOADER }]),
        "POST /post-attachments": () => ({
          bundleId: "asset_bundle_stale",
          uploaderId: UPLOADER,
          tokens: [1, 2, 3, 4].map(() => mockUploadToken(UPLOADER)),
          expiresAt: EXPIRES,
        }),
        "POST /posts": ({ body }) => {
          postCalls++;
          if (postCalls === 1) return refuse("post-attachments/not-found", 404);
          return comment("cmt_retry", {
            body: (body as { body: string }).body,
            own: true,
            createdAt: Date.UTC(2026, 11, 2),
          });
        },
      });
      const element = mountElement(
        api,
        {},
        {
          createUploadClient: (options) =>
            new MockCalmLensAppClient({
              ...options,
              mockOptions: { moderate: () => "allowed", uploader: { access: "token" } },
            }),
        },
      );
      await within(element).findByRole("form", { name: "msg:composer" });
      pickFiles(element, [new File(["png"], "stale.png", { type: "image/png" })]);
      await waitFor(() =>
        expect(element.querySelectorAll('li[data-cl-stage="complete"]')).toHaveLength(1),
      );
      fireEvent.input(within(element).getByRole("textbox", { name: "msg:composer" }), {
        target: { value: "First try" },
      });
      fireEvent.click(within(element).getByRole("button", { name: "msg:post" }));

      await within(element).findByText("msg:failed");
      expect(within(element).queryByText("stale.png")).toBeNull();
      // Retrying sends no dead bundleId.
      fireEvent.click(within(element).getByRole("button", { name: "msg:post" }));
      await waitFor(() => expect(articles(element)).toEqual(["cmt_retry", "cmt_parent"]));
      expect(api.find("POST /posts")[1]?.body).toEqual({
        thread: { key: THREAD },
        body: "First try",
      });

      // Reply composer also has its own attach button.
      fireEvent.click(within(element).getAllByRole("button", { name: "msg:reply" })[0]!);
      const replyForm = await within(element).findByRole("form", { name: "msg:reply-to Ada" });
      expect(within(replyForm).getByRole("button", { name: "msg:attach" })).not.toBeNull();
    });
  });

  it("shows comments, removals and counts as they arrive live", async () => {
    const api = serve({
      "GET /posts": () => page([comment("cmt_1"), comment("cmt_2", { replyCount: 1 })]),
    });
    const element = mountElement(api);
    await waitFor(() => expect(articles(element)).toEqual(["cmt_1", "cmt_2"]));
    const socket = FakeSocket.latest!;
    expect(socket.url).toBe(
      `wss://api.calmlens.com/v1/discussions/${PROJECT}/live?thread=${THREAD}`,
    );

    socket.send({ type: "post", post: comment("cmt_3", { createdAt: Date.UTC(2026, 11, 2) }) });
    await waitFor(() => expect(articles(element)).toEqual(["cmt_3", "cmt_1", "cmt_2"]));
    await waitFor(() =>
      expect(within(element).getByRole("status").textContent).toBe("msg:new-comments-one"),
    );
    socket.send({ type: "post", post: comment("cmt_r", { parentId: "cmt_1", depth: 1 }) });
    socket.send({ type: "count", postCount: 7 });
    await waitFor(() => expect(articles(element)).toEqual(["cmt_3", "cmt_1", "cmt_r", "cmt_2"]));
    expect(within(element.parentElement!).getByRole("region", { name: "msg:count 7" })).toBe(
      element,
    );

    // A removed comment goes; one with replies stays as a placeholder so its replies keep their place.
    socket.send({ type: "removed", postId: "cmt_3" });
    socket.send({ type: "removed", postId: "cmt_2" });
    await waitFor(() => expect(articles(element)).toEqual(["cmt_1", "cmt_r", "cmt_2"]));
    expect(within(element).queryByText("body of cmt_2")).toBeNull();

    element.remove();
    cleanup = undefined;
    expect(socket.closed).toBe(true);
  });

  it("draws the project's theme in readable colours, following the reader's light or dark setting", async () => {
    // A page that follows the reader's setting, which changes below as a browser would.
    document.documentElement.style.colorScheme = "light dark";
    let dark = false;
    const listeners = new Set<() => void>();
    const original = globalThis.matchMedia;
    globalThis.matchMedia = ((query: string) => ({
      get matches() {
        return query === "(prefers-color-scheme: dark)" && dark;
      },
      addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
    })) as unknown as typeof matchMedia;
    try {
      const theme = {
        colorScheme: "auto" as const,
        light: { primary: "#ffee58", surface: null },
        dark: { primary: "#ffee58", surface: null },
        radius: null,
        fontFamily: null,
      };
      const api = serve({ "GET /posts": () => page([comment("cmt_1")], null, [{}, { theme }]) });
      const element = mountElement(api);
      await waitFor(() => expect(element.dataset.clScheme).toBe("light"));
      const property = (name: string) => element.style.getPropertyValue(`--calmlens-theme-${name}`);
      const readable = () => {
        for (const name of ["text", "muted", "link"]) {
          expect(contrastRatio(property(name), property("background"))!).toBeGreaterThanOrEqual(
            4.5,
          );
          expect(contrastRatio(property(name), property("surface"))!).toBeGreaterThanOrEqual(4.5);
        }
        expect(contrastRatio(property("border"), property("background"))!).toBeGreaterThanOrEqual(
          1.22,
        );
        expect(
          contrastRatio(property("primary-text"), property("primary"))!,
        ).toBeGreaterThanOrEqual(4.5);
      };
      readable();
      const lightBackground = property("background");

      dark = true;
      for (const listener of listeners) listener();
      expect(element.dataset.clScheme).toBe("dark");
      expect(property("background")).not.toBe(lightBackground);
      readable();

      element.remove();
      expect(listeners.size).toBe(0);
    } finally {
      globalThis.matchMedia = original;
      document.documentElement.style.colorScheme = "";
    }
  });

  it("loads the theme's Google font for readers, and nothing without one", async () => {
    const fontLinks = () =>
      Array.from(
        document.head.querySelectorAll<HTMLLinkElement>("link[rel=stylesheet][data-calmlens-font]"),
        (link) => link.getAttribute("href"),
      );
    for (const link of document.head.querySelectorAll("link[data-calmlens-font]")) link.remove();

    const plain = mountElement(serve({ "GET /posts": () => page([comment("cmt_1")]) }));
    await waitFor(() => expect(articles(plain)).toEqual(["cmt_1"]));
    expect(fontLinks()).toEqual([]);
    expect(plain.style.getPropertyValue("--calmlens-theme-font")).toBe("");
    plain.remove();

    const font = {
      family: "Lora",
      stack: '"Lora", ui-serif, Georgia, serif',
      stylesheet:
        "https://fonts.googleapis.com/css2?family=Lora:ital,wght@0,400;0,700;1,400&display=swap",
    };
    const themed = () =>
      serve({ "GET /posts": () => page([comment("cmt_1")], null, [{}, { font }]) });
    const first = mountElement(themed());
    await waitFor(() => expect(articles(first)).toEqual(["cmt_1"]));
    await waitFor(() => expect(fontLinks()).toEqual([font.stylesheet]));
    expect(first.style.getPropertyValue("--calmlens-theme-font")).toBe(font.stack);
    // A second widget on the page reuses the stylesheet.
    const second = mountElement(themed());
    await waitFor(() => expect(articles(second)).toEqual(["cmt_1"]));
    expect(fontLinks()).toEqual([font.stylesheet]);
    first.remove();
  });

  it("loads no Google font when the page gives the widget its own font", async () => {
    for (const link of document.head.querySelectorAll("link[data-calmlens-font]")) link.remove();
    const override = document.head.appendChild(document.createElement("style"));
    // The components' stylesheet, and the page's own font for the widget after it.
    override.textContent = `${COMMENTS_STYLES}\ncalmlens-comments { --calmlens-comments-font: Georgia, serif; }`;
    onTestFinished(() => override.remove());
    const font = {
      family: "Lora",
      stack: '"Lora", ui-serif, Georgia, serif',
      stylesheet: "https://fonts.googleapis.com/css2?family=Lora&display=swap",
    };
    const element = mountElement(
      serve({ "GET /posts": () => page([comment("cmt_1")], null, [{}, { font }]) }),
    );
    await waitFor(() => expect(articles(element)).toEqual(["cmt_1"]));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(document.head.querySelectorAll("link[data-calmlens-font]")).toHaveLength(0);
  });

  it("doesn't connect live with no-live", async () => {
    const api = serve({ "GET /posts": () => page([comment("cmt_1")]) });
    const element = mountElement(api, { "no-live": "" });
    await waitFor(() => expect(articles(element)).toEqual(["cmt_1"]));
    expect(FakeSocket.latest).toBeUndefined();
  });
});

describe("fillCommentCounts", () => {
  it("fills each article's count, asking for 50 threads a request", async () => {
    const keys = Array.from({ length: 60 }, (_, i) => `article-${i}`);
    const list = document.body.appendChild(document.createElement("ul"));
    cleanup = () => list.remove();
    for (const key of keys) {
      const item = list.appendChild(document.createElement("li"));
      item.setAttribute("data-calmlens-comment-count", key);
    }
    const api = serve({
      "GET /post-counts": ({ query }) => ({
        counts: Object.fromEntries(
          query
            .getAll("thread")
            .filter((key) => key !== "article-5")
            .map((key) => [key, Number(key.slice(8))]),
        ),
      }),
    });
    const counts = await fillCommentCounts({
      projectId: PROJECT,
      fetch: api.fetch,
      root: list,
      messages,
    });
    expect(api.sent.map((request) => request.query.getAll("thread").length)).toEqual([50, 10]);
    expect(counts["article-12"]).toBe(12);
    expect(counts["article-5"]).toBe(0);
    expect(list.children[1]?.textContent).toBe("msg:count 1");
    expect(list.children[12]?.textContent).toBe("msg:count 12");
  });
});

describe("framework components", () => {
  const props = (api: ReturnType<typeof serve>, onCommentPosted = mock()) => ({
    projectId: PROJECT,
    thread: THREAD,
    fetch: api.fetch,
    WebSocket: FakeSocket as unknown as typeof WebSocket,
    messages,
    onCommentPosted,
  });

  it("renders public replies on the server and keeps them until the live thread takes over", async () => {
    const first = held(page([comment("fresh")]));
    const api = serve({ "GET /posts": first.respond });
    const element = createElement(react.CalmLensComments, {
      ...props(api),
      initialPage: page([
        comment("public", {
          body: "<script>alert(1)</script>",
          replies: [comment("reply", { depth: 1 })],
        }),
        comment("private", { body: "private draft", status: "pending", own: true }),
      ]),
    });
    const container = document.body.appendChild(document.createElement("div"));
    container.innerHTML = renderToString(element);
    expect(api.sent).toHaveLength(0);
    expect(articles(container)).toEqual(["public", "reply"]);
    expect(container.textContent).toContain("<script>alert(1)</script>");
    expect(container.textContent).not.toContain("private draft");
    const errors: unknown[] = [];
    const root = hydrateRoot(container, element, {
      onRecoverableError: (error) => errors.push(error),
    });
    try {
      await waitFor(() => expect(api.sent).toHaveLength(1));
      expect(articles(container)).toEqual(["public", "reply"]);
      first.release();
      await waitFor(() => expect(articles(container)).toEqual(["fresh"]));
      expect(errors).toEqual([]);
    } finally {
      root.unmount();
      container.remove();
    }
  });

  const BINDINGS = [
    {
      name: "React",
      mount: (options: CommentsWidgetOptions) => {
        const container = document.body.appendChild(document.createElement("div"));
        const root = createRoot(container);
        flushSync(() => root.render(createElement(react.CalmLensComments, options)));
        return {
          container,
          unmount: () => {
            root.unmount();
            container.remove();
          },
        };
      },
    },
    {
      name: "Vue",
      mount: (options: CommentsWidgetOptions) => {
        const container = document.body.appendChild(document.createElement("div"));
        const { onCommentPosted, ...rest } = options;
        const app = createApp({
          render: () => h(vue.CalmLensComments, { ...rest, onCommentPosted }),
        });
        app.mount(container);
        return {
          container,
          unmount: () => {
            app.unmount();
            container.remove();
          },
        };
      },
    },
    {
      name: "Svelte",
      mount: (options: CommentsWidgetOptions) => {
        const container = document.body.appendChild(document.createElement("div"));
        const component = mountSvelte(svelte.CalmLensComments, {
          target: container,
          props: options,
        });
        flushSvelte();
        return {
          container,
          unmount: () => {
            void unmountSvelte(component);
            container.remove();
          },
        };
      },
    },
  ];

  for (const binding of BINDINGS) {
    it(`${binding.name} loads the thread and posts as the signed-in commenter`, async () => {
      localStorage.setItem(`calmlens-comments:${PROJECT}`, JSON.stringify(session()));
      const api = serve({
        "GET /posts": () => page([comment("cmt_1")]),
        "POST /posts": () => comment("cmt_new", { own: true, createdAt: Date.UTC(2026, 11, 2) }),
      });
      const posted = mock();
      const mounted = binding.mount(props(api, posted));
      cleanup = mounted.unmount;
      await waitFor(() => expect(articles(mounted.container)).toEqual(["cmt_1"]));
      const field = within(mounted.container).getByRole("textbox", { name: "msg:composer" });
      fireEvent.input(field, { target: { value: "Hi" } });
      fireEvent.click(within(mounted.container).getByRole("button", { name: "msg:post" }));
      await waitFor(() => expect(articles(mounted.container)).toEqual(["cmt_new", "cmt_1"]));
      expect(api.find("POST /posts")[0]?.headers.authorization).toBe("Bearer clas_Grace");
      expect(posted).toHaveBeenCalledTimes(1);
    });
  }

  it("patches likes, live counts and unchanged option updates without rebuilding comment DOM nodes", async () => {
    localStorage.setItem(`calmlens-comments:${PROJECT}`, JSON.stringify(session()));
    const api = serve({
      "GET /posts": () => page([comment("cmt_1", { likes: 2, liked: false })]),
      "PUT /posts/cmt_1/like": () => ({ likes: 3, liked: true }),
    });
    const root = document.body.appendChild(document.createElement("div"));
    const options: CommentsWidgetOptions = {
      projectId: PROJECT,
      thread: THREAD,
      fetch: api.fetch,
      WebSocket: FakeSocket as unknown as typeof WebSocket,
      messages,
    };
    const widget = createCommentsWidget(root, options);
    cleanup = () => {
      widget.destroy();
      root.remove();
    };
    await waitFor(() => expect(articles(root)).toEqual(["cmt_1"]));
    const article = root.querySelector('[data-cl-comment-id="cmt_1"]')!;

    widget.update({
      projectId: PROJECT,
      thread: THREAD,
      fetch: api.fetch,
      WebSocket: FakeSocket as unknown as typeof WebSocket,
      messages,
    });
    expect(root.querySelector('[data-cl-comment-id="cmt_1"]')).toBe(article);

    const likeBtn = within(article as HTMLElement).getByRole("button", { name: /msg:like/ });
    fireEvent.click(likeBtn);
    await waitFor(() => expect(likeBtn.getAttribute("aria-pressed")).toBe("true"));
    expect(root.querySelector('[data-cl-comment-id="cmt_1"]')).toBe(article);

    FakeSocket.latest!.send({ type: "count", postCount: 7 });
    await waitFor(() => expect(within(root).getByRole("heading").textContent).toBe("msg:count 7"));
    expect(root.querySelector('[data-cl-comment-id="cmt_1"]')).toBe(article);
  });

  it("shows a signed-out reader's first page on the server, open or closed", () => {
    const open = document.body.appendChild(document.createElement("div"));
    const closed = document.body.appendChild(document.createElement("div"));
    cleanup = () => {
      open.remove();
      closed.remove();
    };

    open.innerHTML = renderToString(
      createElement(react.CalmLensComments, {
        ...props(serve({})),
        initialPage: page([comment("cmt_1")]),
      }),
    );
    // The comment box comes with signing in, as it does in the browser
    expect(within(open).queryByRole("textbox", { hidden: true })).toBeNull();
    expect(within(open).queryByText("msg:closed")).toBeNull();

    closed.innerHTML = renderToString(
      createElement(react.CalmLensComments, {
        ...props(serve({})),
        initialPage: {
          thread: { postCount: 1, status: "closed" },
          posts: [comment("cmt_1")],
        },
      }),
    );
    expect(within(closed).queryByRole("textbox", { hidden: true })).toBeNull();
    expect(within(closed).getByText("msg:closed").textContent).toBe("msg:closed");
  });

  it("waits for getToken before fetching GET /posts and sends one unauthenticated request when signed out", async () => {
    const pendingToken = held<string | null>(null);
    const getToken = mock(() => pendingToken.respond());
    const api = serve({
      "GET /posts": () => page([comment("cmt_1")]),
    });
    const element = mountElement(api, {}, { getToken });

    await waitFor(() => expect(getToken).toHaveBeenCalledTimes(1));
    expect(api.find("GET /posts")).toHaveLength(0);

    pendingToken.release();
    await waitFor(() => expect(articles(element)).toEqual(["cmt_1"]));
    expect(api.find("GET /posts")).toHaveLength(1);
    expect(api.find("GET /posts")[0]?.headers.authorization).toBeUndefined();
    expect(within(element).getByRole("button", { name: "msg:sign-in" }).getAttribute("type")).toBe(
      "button",
    );
  });

  it("waits for getToken and sends only one authenticated GET /posts when SSO succeeds", async () => {
    const pendingToken = held<string | null>(token("user-1"));
    const getToken = mock(() => pendingToken.respond());
    const api = serve({
      "GET /posts": (sent) =>
        page([comment(sent.headers.authorization ? "cmt_auth" : "cmt_public")]),
      "POST /sessions/sso": () => session(),
    });
    const element = mountElement(api, {}, { getToken });

    await waitFor(() => expect(getToken).toHaveBeenCalledTimes(1));
    expect(api.find("GET /posts")).toHaveLength(0);

    pendingToken.release();
    await waitFor(() => expect(articles(element)).toEqual(["cmt_auth"]));
    const gets = api.find("GET /posts");
    expect(gets).toHaveLength(1);
    expect(gets[0]?.headers.authorization).toBe("Bearer clas_Grace");
    const box = within(element).getByRole("textbox", {
      name: "msg:composer",
    }) as HTMLTextAreaElement;
    expect(box.disabled).toBe(false);
  });

  it("re-sorts comments when a live update changes featured status", async () => {
    const older = comment("cmt_1", { createdAt: Date.UTC(2026, 11, 1) });
    const newer = comment("cmt_2", { createdAt: Date.UTC(2026, 11, 2) });
    const api = serve({ "GET /posts": () => page([newer, older]) });
    const element = mountElement(api);
    await waitFor(() => expect(articles(element)).toEqual(["cmt_2", "cmt_1"]));

    FakeSocket.latest!.send({ type: "post", post: { ...older, featured: true } });
    await waitFor(() => expect(articles(element)).toEqual(["cmt_1", "cmt_2"]));

    FakeSocket.latest!.send({ type: "post", post: { ...older, featured: false } });
    await waitFor(() => expect(articles(element)).toEqual(["cmt_2", "cmt_1"]));
  });

  it("sorts newly inserted restored comments by active sort order while keeping featured first", async () => {
    const featured = comment("cmt_feat", {
      featured: true,
      likes: 1,
      createdAt: Date.UTC(2026, 11, 1),
    });
    const middle = comment("cmt_mid", { likes: 5, createdAt: Date.UTC(2026, 11, 3) });
    const newest = comment("cmt_new", { likes: 2, createdAt: Date.UTC(2026, 11, 5) });
    let currentSort = "newest";
    const api = serve({
      "GET /posts": ({ query }) => {
        currentSort = query.get("sort") ?? "newest";
        if (currentSort === "oldest") return page([featured, middle, newest]);
        if (currentSort === "top") return page([featured, middle, newest]);
        return page([featured, newest, middle]);
      },
    });
    const element = mountElement(api);
    await waitFor(() => expect(articles(element)).toEqual(["cmt_feat", "cmt_new", "cmt_mid"]));

    // Restored older comment under newest sort lands after middle, keeping featured first.
    FakeSocket.latest!.send({
      type: "post",
      post: comment("cmt_restored_old", { likes: 10, createdAt: Date.UTC(2026, 11, 2) }),
    });
    await waitFor(() =>
      expect(articles(element)).toEqual(["cmt_feat", "cmt_new", "cmt_mid", "cmt_restored_old"]),
    );

    // Switch to top sort and insert a restored comment with higher likes than middle.
    const select = within(element).getByRole("combobox", { name: "msg:sort" }) as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "top" } });
    await waitFor(() => expect(articles(element)).toEqual(["cmt_feat", "cmt_mid", "cmt_new"]));
    FakeSocket.latest!.send({
      type: "post",
      post: comment("cmt_restored_top", { likes: 20, createdAt: Date.UTC(2026, 11, 2) }),
    });
    await waitFor(() =>
      expect(articles(element)).toEqual(["cmt_feat", "cmt_restored_top", "cmt_mid", "cmt_new"]),
    );

    // Switch to oldest sort and insert a restored comment older than middle.
    fireEvent.change(select, { target: { value: "oldest" } });
    await waitFor(() => expect(articles(element)).toEqual(["cmt_feat", "cmt_mid", "cmt_new"]));
    FakeSocket.latest!.send({
      type: "post",
      post: comment("cmt_restored_earliest", { likes: 0, createdAt: Date.UTC(2026, 11, 2) }),
    });
    await waitFor(() =>
      expect(articles(element)).toEqual([
        "cmt_feat",
        "cmt_restored_earliest",
        "cmt_mid",
        "cmt_new",
      ]),
    );
  });

  it("ends an SSO session when token is removed while preserving an email-code session", async () => {
    const api = serve({
      "POST /sessions/sso": () => session(),
      "DELETE /sessions/current": () => new Response(null, { status: 204 }),
      "GET /posts": () => page([comment("cmt_1")]),
    });
    const sessions: unknown[] = [];
    const element = mountElement(api, { token: token("user-1") });
    element.addEventListener("calmlens-session-change", (event) =>
      sessions.push(event.detail?.name ?? null),
    );
    await within(element).findByRole("textbox", { name: "msg:composer" });
    expect(sessions).toEqual(["Grace"]);

    element.removeAttribute("token");
    await within(element).findByRole("button", { name: "msg:sign-in" });
    await waitFor(() => expect(api.find("DELETE /sessions/current")).toHaveLength(1));
    expect(localStorage.getItem(`calmlens-comments:${PROJECT}`)).toBeNull();
    expect(sessions).toEqual(["Grace", null]);
    element.remove();

    // Email-code sign-in stays signed in when an unrelated token attribute is removed.
    localStorage.setItem(
      `calmlens-comments:${PROJECT}`,
      JSON.stringify(session("Ada", "athr_ada")),
    );
    const emailApi = serve({
      "DELETE /sessions/current": () => new Response(null, { status: 204 }),
      "GET /posts": () => page([]),
    });
    const emailEl = mountElement(emailApi, { token: "" });
    await within(emailEl).findByRole("button", { name: "msg:account" });
    emailEl.setAttribute("token", token("user-1"));
    emailEl.removeAttribute("token");
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(emailApi.find("DELETE /sessions/current")).toHaveLength(0);
    expect(within(emailEl).getByRole("button", { name: "msg:account" })).toBeTruthy();
    emailEl.remove();

    // Mounting with explicit token="" (null) clears an existing SSO session on initial mount.
    localStorage.setItem(`calmlens-comments:${PROJECT}`, JSON.stringify(session()));
    const ssoClearApi = serve({
      "DELETE /sessions/current": () => new Response(null, { status: 204 }),
      "GET /posts": () => page([comment("cmt_1")]),
    });
    const clearedEl = mountElement(ssoClearApi, { token: "" });
    await within(clearedEl).findByRole("button", { name: "msg:sign-in" });
    await waitFor(() => expect(ssoClearApi.find("DELETE /sessions/current")).toHaveLength(1));
    expect(ssoClearApi.find("GET /posts")[0]?.headers.authorization).toBeUndefined();
    expect(localStorage.getItem(`calmlens-comments:${PROJECT}`)).toBeNull();
  });

  it("fires onSessionChange on initial mount and re-checks when getToken reference changes", async () => {
    // 1. Signed-out initial mount emits null once settled.
    const signedOutSessions: unknown[] = [];
    const signedOutEl = mountElement(serve({ "GET /posts": () => page([]) }));
    signedOutEl.addEventListener("calmlens-session-change", (event) =>
      signedOutSessions.push(event.detail?.name ?? null),
    );
    await waitFor(() => expect(signedOutSessions).toEqual([null]));
    signedOutEl.remove();

    // 2. Restored session on initial mount emits the restored author once settled.
    localStorage.setItem(
      `calmlens-comments:${PROJECT}`,
      JSON.stringify(session("Ada", "athr_ada")),
    );
    const restoredSessions: unknown[] = [];
    const restoredEl = mountElement(
      serve({
        "GET /posts": () => page([]),
        "GET /me": () => ({ ...session("Ada", "athr_ada").author, publishedPosts: 3 }),
      }),
    );
    restoredEl.addEventListener("calmlens-session-change", (event) =>
      restoredSessions.push(event.detail?.publishedPosts),
    );
    await waitFor(() => expect(restoredSessions).toEqual([3]));
    restoredEl.remove();
    localStorage.clear();

    // 3. Updating getToken reference re-checks SSO (Web Component & React).
    const ssoApi = serve({
      "GET /posts": () => page([]),
      "POST /sessions/sso": () => session(),
    });
    const getTokenNull = mock(async () => null);
    const getTokenGrace = mock(async () => token("user-1"));
    const el = mountElement(ssoApi, {}, { getToken: getTokenNull });
    await within(el).findByRole("button", { name: "msg:sign-in" });
    expect(getTokenNull).toHaveBeenCalledTimes(1);

    el.getToken = getTokenGrace;
    await within(el).findByRole("textbox", { name: "msg:composer" });
    expect(getTokenGrace).toHaveBeenCalledTimes(1);
    el.remove();
    localStorage.clear();

    // React prop changes for getToken and token removal.
    const reactSessions: unknown[] = [];
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    cleanup = () => {
      flushSync(() => root.unmount());
      host.remove();
    };
    const renderReact = (extra: Partial<CommentsWidgetOptions>) => {
      flushSync(() => {
        root.render(
          createElement(react.CalmLensComments, {
            projectId: PROJECT,
            thread: THREAD,
            fetch: ssoApi.fetch,
            WebSocket: FakeSocket as unknown as typeof WebSocket,
            messages,
            onSessionChange: (author) => reactSessions.push(author?.name ?? null),
            ...extra,
          }),
        );
      });
    };
    renderReact({ getToken: async () => null });
    await within(host).findByRole("button", { name: "msg:sign-in" });
    await waitFor(() => expect(reactSessions).toEqual([null]));

    renderReact({ getToken: async () => token("user-1") });
    await within(host).findByRole("textbox", { name: "msg:composer" });
    await waitFor(() => expect(reactSessions).toEqual([null, "Grace"]));
  });
});

describe("CommentsApi", () => {
  const listing = (fetch: (url: string, init: RequestInit) => Promise<Response>) =>
    new CommentsApi({ projectId: PROJECT, fetch, timeoutMs: 50 }).listComments({ thread: THREAD });

  it("tries a read again after an outage or a network failure, and then answers", async () => {
    const answers = [
      () => Promise.resolve(new Response("{}", { status: 503 })),
      () => Promise.reject(new TypeError("Failed to fetch")),
      () => Promise.resolve(Response.json(page([comment("cmt_1")]))),
    ];
    let calls = 0;
    const loaded = await listing(() => answers[calls++]!());
    expect([calls, loaded.posts.map((c) => c.id)]).toEqual([3, ["cmt_1"]]);
  });

  it("gives up on a read that hangs with sdk/timeout, after trying it three times", async () => {
    let calls = 0;
    const signals: AbortSignal[] = [];
    const failure = await listing((_, init) => {
      calls++;
      signals.push(init.signal!);
      return new Promise(() => {});
    }).catch((error: { code?: string }) => error.code);
    expect([failure, calls]).toEqual(["sdk/timeout", 3]);
    // Each hung request is cancelled.
    expect(signals.map((signal) => signal.aborted)).toEqual([true, true, true]);
  });

  it("doesn't send a comment twice", async () => {
    let calls = 0;
    const failure = await new CommentsApi({
      projectId: PROJECT,
      fetch: () => {
        calls++;
        return Promise.resolve(new Response("{}", { status: 503 }));
      },
    })
      .postComment({ thread: { key: THREAD }, body: "Hi" })
      .catch((error: { status?: number }) => error.status);
    expect([failure, calls]).toEqual([503, 1]);
  });
});

describe("<calmlens-comments> upgrade, cross-tab sync, and error serialization", () => {
  it("triggers only one authenticated GET /posts when getToken is set before custom element upgrade", async () => {
    const api = serve({
      "POST /sessions/sso": () => session(),
      "GET /posts": () => page([comment("cmt_1")]),
    });
    const tag = "calmlens-comments-upgrade-test";
    const el = document.createElement(tag) as HTMLElement & {
      getToken?: () => Promise<string>;
      fetch?: typeof fetch;
      WebSocket?: typeof WebSocket;
      messages?: Record<string, string>;
    };
    el.setAttribute("project-id", PROJECT);
    el.setAttribute("thread", THREAD);
    el.getToken = async () => token("user-1");
    el.fetch = api.fetch as unknown as typeof fetch;
    el.WebSocket = FakeSocket as unknown as typeof WebSocket;
    el.messages = messages;

    document.body.append(el);
    cleanup = () => el.remove();

    // Upgrading a connected element fires attributeChangedCallback before connectedCallback.
    customElements.define(tag, class extends CalmLensCommentsElement {});

    await within(el).findByRole("textbox", { name: "msg:composer" });
    const postGets = api.find("GET /posts");
    expect(postGets).toHaveLength(1);
    expect(postGets[0]?.headers.authorization).toBe(`Bearer ${session().session}`);
  });

  it("ignores cross-tab localStorage session updates when token='' or token=null is active", async () => {
    const api = serve({
      "GET /posts": () => page([comment("cmt_1")]),
    });
    const element = mountElement(api, { token: "" });
    await within(element).findByRole("button", { name: "msg:sign-in" });
    const initialPosts = api.find("GET /posts").length;

    const storageKey = `calmlens-comments:${PROJECT}`;
    localStorage.setItem(storageKey, JSON.stringify(session("OtherTab", "athr_other")));
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: storageKey,
        newValue: localStorage.getItem(storageKey),
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(within(element).getByRole("button", { name: "msg:sign-in" })).toBeTruthy();
    expect(within(element).queryByRole("button", { name: "msg:account" })).toBeNull();
    expect(api.find("GET /posts")).toHaveLength(initialPosts);
  });

  it("serializes message and code on calmlens-load-error evt.detail", async () => {
    const api = serve({
      "GET /posts": () =>
        Response.json({ code: "project/not-found", message: "Project missing" }, { status: 404 }),
    });
    const events: string[] = [];
    const el = document.createElement("calmlens-comments");
    el.setAttribute("project-id", PROJECT);
    el.setAttribute("thread", THREAD);
    Object.assign(el, { fetch: api.fetch, WebSocket: FakeSocket, messages });
    el.addEventListener("calmlens-load-error", (evt) => {
      events.push(JSON.stringify((evt as CustomEvent).detail));
    });
    document.body.append(el);
    cleanup = () => el.remove();

    await waitFor(() => expect(events).toHaveLength(1));
    expect(JSON.parse(events[0]!)).toMatchObject({
      name: "CommentsApiError",
      code: "project/not-found",
      message: "Project missing",
      status: 404,
    });
  });

  it("emits calmlens-load-error once on 403 project/origin-not-allowed with synchronous and async tokens", async () => {
    const warn = console.warn;
    console.warn = () => {};
    onTestFinished(() => {
      console.warn = warn;
    });

    // 1. Synchronous token on mount.
    const syncApi = serve({
      "POST /sessions/sso": () => refuse("project/origin-not-allowed", 403),
      "GET /posts": () => refuse("project/origin-not-allowed", 403),
    });
    const syncErrors: Array<{ code: string; status?: number }> = [];
    const syncEl = mountElement(syncApi, { token: token("user-1") });
    syncEl.addEventListener("calmlens-load-error", (event) => {
      syncErrors.push((event as CustomEvent).detail);
    });
    await within(syncEl).findByRole("alert");
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(syncErrors).toHaveLength(1);
    expect(syncErrors[0]).toMatchObject({ code: "project/origin-not-allowed", status: 403 });

    // 2. Async token set after mount failed.
    const asyncApi = serve({
      "POST /sessions/sso": () => refuse("project/origin-not-allowed", 403),
      "GET /posts": () => refuse("project/origin-not-allowed", 403),
    });
    const asyncErrors: Array<{ code: string; status?: number }> = [];
    const asyncEl = mountElement(asyncApi);
    asyncEl.addEventListener("calmlens-load-error", (event) => {
      asyncErrors.push((event as CustomEvent).detail);
    });
    await within(asyncEl).findByRole("alert");
    expect(asyncErrors).toHaveLength(1);
    asyncEl.token = token("user-1");
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(asyncErrors).toHaveLength(1);
    expect(asyncApi.find("POST /sessions/sso")).toHaveLength(0);

    // 3. Async token arriving while initial GET /posts is still in flight.
    const heldPosts = held(refuse("project/origin-not-allowed", 403));
    const raceApi = serve({
      "POST /sessions/sso": () => refuse("project/origin-not-allowed", 403),
      "GET /posts": () => heldPosts.respond(),
    });
    const raceErrors: Array<{ code: string; status?: number }> = [];
    const raceEl = mountElement(raceApi);
    raceEl.addEventListener("calmlens-load-error", (event) => {
      raceErrors.push((event as CustomEvent).detail);
    });
    await waitFor(() => expect(raceApi.find("GET /posts")).toHaveLength(1));
    raceEl.token = token("user-1");
    await waitFor(() => expect(raceApi.find("POST /sessions/sso")).toHaveLength(1));
    heldPosts.release();
    await within(raceEl).findByRole("alert");
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(raceErrors).toHaveLength(1);
    expect(raceErrors[0]).toMatchObject({ code: "project/origin-not-allowed", status: 403 });
  });

  it("keeps --calmlens-theme-* inline CSS variables on Svelte CalmLensComments after initialPage hydration", async () => {
    const initialPage = {
      thread: { postCount: 1 },
      posts: [{ id: "cmt_1", author: { name: "Ada" }, status: "published", body: "Hello" }],
    };
    const renderSsr = Bun.spawnSync({
      cmd: [process.execPath, "run", "./server-render.ts", "--without-compiled"],
      cwd: import.meta.dir,
      stdin: Buffer.from(
        JSON.stringify({
          CalmLensComments: {
            projectId: PROJECT,
            thread: THREAD,
            live: false,
            style: "margin-top: 12px",
            initialPage,
          },
        }),
      ),
      stdout: "pipe",
      stderr: "pipe",
    });
    if (renderSsr.exitCode) throw Error(renderSsr.stderr.toString());
    const rendered = JSON.parse(renderSsr.stdout.toString()) as { CalmLensComments: string[] };
    const svelteHtml = rendered.CalmLensComments[2]!;

    const container = document.body.appendChild(document.createElement("div"));
    container.innerHTML = svelteHtml;

    const api = serve({
      "GET /posts": () =>
        page([comment("cmt_1")], null, [
          { postCount: 1 },
          {
            theme: {
              colorScheme: "light",
              light: { primary: "#0369a1", surface: "#f1f5f9" },
              dark: { primary: null, surface: null },
              radius: 10,
              fontFamily: null,
            },
          },
        ]),
    });

    const instance = hydrateSvelte(svelte.CalmLensComments, {
      target: container,
      props: {
        projectId: PROJECT,
        thread: THREAD,
        live: false,
        style: "margin-top: 12px",
        initialPage,
        fetch: api.fetch,
        WebSocket: FakeSocket as unknown as typeof WebSocket,
        messages,
      },
      recover: false,
    });
    cleanup = () => {
      void unmountSvelte(instance);
      container.remove();
    };
    await tickSvelte();

    await waitFor(() => expect(within(container).getByRole("combobox")).toBeTruthy());
    const widgetRoot = container.querySelector(
      '[data-cl-widget="comments"]:last-child',
    ) as HTMLElement;
    await waitFor(() => expect(widgetRoot.style.display).toBe(""));
    expect(widgetRoot.style.marginTop).toBe("12px");
    expect(widgetRoot.style.getPropertyValue("--calmlens-theme-primary")).toBe("#0369a1");
    expect(widgetRoot.style.getPropertyValue("--calmlens-theme-surface")).toBe("#f1f5f9");
  });
});
