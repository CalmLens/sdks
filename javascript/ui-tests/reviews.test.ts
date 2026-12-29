import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { mount as mountSvelte, unmount as unmountSvelte } from "svelte";
import { createApp, h } from "vue";
import "../src/elements";
import type { CalmLensReviewsElement } from "../src/elements";
import * as react from "../src/react";
import * as svelte from "../src/svelte/index.js";
import {
  type CommentsFetch,
  createReviewsWidget,
  fillReviewSummaries,
  type PostRating,
  type RatingSummary,
  type WidgetAuthor,
  type WidgetPost,
  type WidgetPostPage,
} from "../src/ui";
import * as vue from "../src/vue";
import { author, comment, PROJECT, page } from "./comment-fixtures";

const THREAD = "product-42";
const EXPIRES = Date.now() + 3_600_000;

const token = (user: string, verified?: boolean | string[]) =>
  `clct_${btoa(
    JSON.stringify({
      v: 1,
      p: PROJECT,
      k: "clsk_x",
      e: EXPIRES,
      a: { u: user, n: user, ...(verified !== undefined ? { v: verified } : {}) },
    }),
  ).replaceAll("=", "")}.${"a".repeat(64)}`;

const summary = (counts: [number, number, number, number, number]): RatingSummary => {
  const total = counts.reduce((sum, n) => sum + n, 0);
  const weighted = counts.reduce((sum, n, idx) => sum + n * (idx + 1), 0);
  return {
    count: total,
    average: total > 0 ? Math.round((weighted / total) * 10) / 10 : 0,
    counts: {
      "1": counts[0],
      "2": counts[1],
      "3": counts[2],
      "4": counts[3],
      "5": counts[4],
    },
  };
};

const sessionAuthor = (authorId: string, name: string): WidgetAuthor => ({
  authorId,
  name,
  avatar: null,
  email: null,
  replyEmails: true,
  publishedPosts: 0,
  createdAt: 0,
  lastSeenAt: 0,
});

const makeReview = (overrides: Partial<WidgetPost> = {}): WidgetPost =>
  comment("rev_1", {
    author: author("author_1", "Maya"),
    body: "Battery lasted all week.",
    title: "Solid build",
    rating: 5,
    verified: true,
    likes: 3,
    replies: [],
    createdAt: Date.now() - 60_000,
    ...overrides,
  });

const makePage = (overrides: Partial<WidgetPostPage> = {}): WidgetPostPage => ({
  ...page(
    [
      makeReview({ id: "rev_1", rating: 5, title: "Solid build", verified: true }),
      makeReview({
        id: "rev_2",
        author: author("author_2", "Liam"),
        rating: 4,
        title: "Good value",
        body: "Shipping was fast.",
        verified: false,
        likes: 0,
        replies: [
          makeReview({
            id: "reply_1",
            parentId: "rev_2",
            depth: 1,
            author: author("author_shop", "Store team"),
            rating: null,
            title: null,
            body: "Thanks for the review!",
            verified: false,
          }),
        ],
        replyCount: 1,
      }),
    ],
    null,
    [{ ratingSummary: summary([0, 0, 0, 1, 1]) }, { branding: true }],
  ),
  ...overrides,
});

class MockWebSocket extends EventTarget {
  static latest: MockWebSocket | undefined;
  readyState = 1;
  constructor(readonly url: string) {
    super();
    MockWebSocket.latest = this;
  }
  close() {
    this.readyState = 3;
  }
}

interface RecordedRequest {
  method: string;
  url: URL;
  body: unknown;
}

function createFakeApi(initialPage: WidgetPostPage) {
  let pageState = structuredClone(initialPage);
  const requests: RecordedRequest[] = [];
  const fetchFn: CommentsFetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : String(input));
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    requests.push({ method, url, body });

    if (method === "GET" && url.pathname.endsWith("/post-counts")) {
      return new Response(
        JSON.stringify({
          counts: { [THREAD]: pageState.thread.postCount },
          ratings: { [THREAD]: pageState.thread.ratingSummary },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }

    if (method === "POST" && url.pathname.endsWith("/sessions/sso")) {
      return new Response(
        JSON.stringify({
          session: "sess_1",
          expiresAt: EXPIRES,
          author: sessionAuthor("author_viewer", "Viewer"),
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }

    if (method === "GET" && url.pathname.endsWith("/posts")) {
      return new Response(JSON.stringify(pageState), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }

    if (method === "POST" && url.pathname.endsWith("/posts")) {
      const payload = body as { body: string; title?: string; rating?: number };
      const created = makeReview({
        id: "rev_new",
        author: author("author_viewer", "Viewer"),
        body: payload.body,
        title: payload.title ?? null,
        rating: (payload.rating ?? 5) as PostRating,
        verified: true,
      });
      pageState = {
        ...pageState,
        posts: [created, ...pageState.posts],
        viewerReview: created,
        thread: {
          ...pageState.thread,
          postCount: pageState.thread.postCount + 1,
          ratingSummary: summary([0, 0, 0, 1, 2]),
        },
      };
      return new Response(JSON.stringify(created), {
        status: 201,
        headers: { "content-type": "application/json" },
      });
    }

    if (method === "PATCH" && /\/posts\/[^/]+$/.test(url.pathname)) {
      const payload = body as { body?: string; title?: string | null; rating?: number };
      const updated = {
        ...pageState.viewerReview!,
        ...(payload.body !== undefined ? { body: payload.body } : {}),
        ...(payload.title !== undefined ? { title: payload.title } : {}),
        ...(payload.rating !== undefined ? { rating: payload.rating as PostRating } : {}),
        editedAt: Date.now(),
      };
      pageState = {
        ...pageState,
        viewerReview: updated,
        posts: pageState.posts.map((post) => (post.id === updated.id ? updated : post)),
      };
      return new Response(JSON.stringify(updated), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }

    if (method === "PUT" && url.pathname.endsWith("/like")) {
      return new Response(JSON.stringify({ likes: 4, liked: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ code: "misc/not-found" }), {
      status: 404,
      headers: { "content-type": "application/json" },
    });
  };
  return { fetchFn, requests, setPage: (next: WidgetPostPage) => (pageState = next) };
}

describe("CalmLens Reviews widget", () => {
  let root: HTMLDivElement;

  beforeEach(() => {
    root = document.createElement("div");
    document.body.append(root);
    localStorage.clear();
    MockWebSocket.latest = undefined;
  });

  afterEach(() => {
    root.remove();
  });

  it("links to the reviews page under the reviews, and not once the thread says to hide it", async () => {
    const api = createFakeApi(makePage());
    const mountWidget = () =>
      createReviewsWidget(root, {
        projectId: PROJECT,
        thread: THREAD,
        fetch: api.fetchFn,
        live: false,
      });
    const shown = mountWidget();
    const link = await within(root).findByRole("link", { name: "Reviews by CalmLens" });
    expect(link.getAttribute("href")).toBe(
      "https://calmlens.com/reviews?utm_source=reviews-widget",
    );
    shown.destroy();

    const hiddenPage = makePage();
    hiddenPage.thread.settings.branding = false;
    api.setPage(hiddenPage);
    const hidden = mountWidget();
    await within(root).findByText("Thanks for the review!");
    expect(within(root).queryByRole("link", { name: "Reviews by CalmLens" })).toBeNull();
    hidden.destroy();
  });

  it("renders summary, histogram, verified badge, replies, filters and sorting", async () => {
    const api = createFakeApi(makePage());
    const summaries: RatingSummary[] = [];
    const widget = createReviewsWidget(root, {
      projectId: PROJECT,
      thread: THREAD,
      baseUrl: "https://api.test/v1",
      fetch: api.fetchFn,
      WebSocket: MockWebSocket as unknown as typeof WebSocket,
      onSummaryChange: (next) => summaries.push(next),
    });

    await waitFor(() => expect(root.textContent).toContain("Solid build"));
    expect(root.textContent).toContain("4.5");
    expect(root.textContent).toContain("Thanks for the review!");
    expect(root.querySelector('[data-cl-part="review-verified"]')).not.toBeNull();
    expect(summaries.at(-1)?.count).toBe(2);

    // Filter by 5-star histogram bar.
    const fiveStarBar = within(root).getByRole("button", { name: /5 stars/i });
    fireEvent.click(fiveStarBar);
    await waitFor(() =>
      expect(api.requests.some((req) => req.url.searchParams.get("rating") === "5")).toBe(true),
    );

    // Toggle With photos and Verified chips.
    fireEvent.click(within(root).getByRole("button", { name: "With photos" }));
    fireEvent.click(within(root).getByRole("button", { name: "Verified" }));
    await waitFor(() =>
      expect(
        api.requests.some(
          (req) =>
            req.url.searchParams.get("withMedia") === "true" &&
            req.url.searchParams.get("verified") === "true",
        ),
      ).toBe(true),
    );

    // Sort by highest rated.
    const select = root.querySelector<HTMLSelectElement>('[data-cl-part="reviews-select"]')!;
    fireEvent.change(select, { target: { value: "highest" } });
    await waitFor(() =>
      expect(api.requests.some((req) => req.url.searchParams.get("sort") === "highest")).toBe(true),
    );

    // Live rating update over WebSocket refreshes header summary.
    const ws = MockWebSocket.latest!;
    ws.dispatchEvent(
      new MessageEvent("message", {
        data: JSON.stringify({ type: "rating", ratingSummary: summary([0, 0, 0, 0, 3]) }),
      }),
    );
    await waitFor(() => expect(root.textContent).toContain("5.0"));
    expect(summaries.at(-1)?.average).toBe(5);

    widget.destroy();
  });

  it("submits a new review with star rating and headline, then supports rating-only edit and helpful vote", async () => {
    const api = createFakeApi(makePage());
    const posted = mock(() => {});
    const widget = createReviewsWidget(root, {
      projectId: PROJECT,
      thread: THREAD,
      token: token("viewer", true),
      baseUrl: "https://api.test/v1",
      fetch: api.fetchFn,
      WebSocket: MockWebSocket as unknown as typeof WebSocket,
      onReviewPosted: posted,
    });

    await waitFor(() =>
      expect(within(root).getByRole("radiogroup", { name: "Rating" })).toBeTruthy(),
    );

    const fourStar = within(root).getByRole("radio", { name: /4 stars/i });
    fireEvent.click(fourStar);
    const titleInput = root.querySelector<HTMLInputElement>('input[data-cl-part="reviews-input"]')!;
    fireEvent.input(titleInput, { target: { value: "Great everyday tool" } });
    const bodyInput = root.querySelector<HTMLTextAreaElement>(
      'textarea[data-cl-part="reviews-input"]',
    )!;
    fireEvent.input(bodyInput, { target: { value: "Worth every penny." } });
    fireEvent.click(within(root).getByRole("button", { name: "Post review" }));

    await waitFor(() => expect(posted).toHaveBeenCalledTimes(1));
    expect(
      api.requests.find((req) => req.method === "POST" && req.url.pathname.endsWith("/posts"))
        ?.body,
    ).toMatchObject({
      rating: 4,
      title: "Great everyday tool",
      body: "Worth every penny.",
    });

    // Viewer now has an existing review and can update only its rating.
    await waitFor(() =>
      expect(within(root).getByRole("button", { name: "Edit your review" })).toBeTruthy(),
    );
    fireEvent.click(within(root).getByRole("button", { name: "Edit your review" }));
    fireEvent.click(within(root).getByRole("radio", { name: /5 stars/i }));
    fireEvent.click(within(root).getByRole("button", { name: "Save changes" }));

    await waitFor(() =>
      expect(
        api.requests.some((req) => req.method === "PATCH" && req.url.pathname.endsWith("/rev_new")),
      ).toBe(true),
    );

    // Helpful vote toggle calls PUT /like.
    const helpfulButton = within(
      root.querySelector<HTMLElement>('[data-cl-review-id="rev_1"]')!,
    ).getByRole("button", { name: /Helpful/i });
    fireEvent.click(helpfulButton);
    await waitFor(() =>
      expect(
        api.requests.some((req) => req.method === "PUT" && req.url.pathname.endsWith("/like")),
      ).toBe(true),
    );

    widget.destroy();
  });

  it("mounts <calmlens-reviews> and emits calmlens-summary-change", async () => {
    const api = createFakeApi(makePage());
    const el = document.createElement("calmlens-reviews") as CalmLensReviewsElement;
    let observedCount = 0;
    el.addEventListener("calmlens-summary-change", (event) => {
      observedCount = (event as CustomEvent<RatingSummary>).detail.count;
    });
    el.fetch = api.fetchFn;
    el.WebSocket = MockWebSocket as unknown as typeof WebSocket;
    el.setAttribute("project-id", PROJECT);
    el.setAttribute("thread", THREAD);
    el.setAttribute("base-url", "https://api.test/v1");
    root.append(el);

    await waitFor(() => expect(el.textContent).toContain("Solid build"));
    expect(observedCount).toBe(2);
    el.remove();
  });

  it("renders React, Vue and Svelte components and previews", async () => {
    const pageData = makePage();
    const ssrHtml = renderToString(createElement(react.CalmLensReviewsPreview, { page: pageData }));
    expect(ssrHtml).toContain("Solid build");
    expect(ssrHtml).toContain("4.5");

    const reactApi = createFakeApi(pageData);
    const reactHost = document.createElement("div");
    root.append(reactHost);
    const reactRoot = createRoot(reactHost);
    reactRoot.render(
      createElement(react.CalmLensReviews, {
        projectId: PROJECT,
        thread: THREAD,
        baseUrl: "https://api.test/v1",
        fetch: reactApi.fetchFn,
        WebSocket: MockWebSocket as unknown as typeof WebSocket,
        initialPage: pageData,
      }),
    );
    await waitFor(() => expect(reactHost.textContent).toContain("Solid build"));
    reactRoot.unmount();

    const vueApi = createFakeApi(pageData);
    const vueHost = document.createElement("div");
    root.append(vueHost);
    const app = createApp(() =>
      h(vue.CalmLensReviews, {
        projectId: PROJECT,
        thread: THREAD,
        baseUrl: "https://api.test/v1",
        fetch: vueApi.fetchFn,
        WebSocket: MockWebSocket as unknown as typeof WebSocket,
        initialPage: pageData,
      }),
    );
    app.mount(vueHost);
    await waitFor(() => expect(vueHost.textContent).toContain("Solid build"));
    app.unmount();

    const svelteApi = createFakeApi(pageData);
    const svelteHost = document.createElement("div");
    root.append(svelteHost);
    const mounted = mountSvelte(svelte.CalmLensReviews, {
      target: svelteHost,
      props: {
        projectId: PROJECT,
        thread: THREAD,
        baseUrl: "https://api.test/v1",
        fetch: svelteApi.fetchFn,
        WebSocket: MockWebSocket as unknown as typeof WebSocket,
        initialPage: pageData,
      },
    });
    await waitFor(() => expect(svelteHost.textContent).toContain("Solid build"));
    await unmountSvelte(mounted);
  });

  it("fills [data-calmlens-review-summary] elements from post-counts", async () => {
    const api = createFakeApi(makePage());
    const badge = document.createElement("span");
    badge.setAttribute("data-calmlens-review-summary", THREAD);
    root.append(badge);

    const result = await fillReviewSummaries({
      projectId: PROJECT,
      baseUrl: "https://api.test/v1",
      fetch: api.fetchFn,
      root,
    });
    expect(result[THREAD]?.average).toBe(4.5);
    expect(badge.textContent).toContain("4.5 (2)");
    expect(badge.querySelector('[role="img"]')?.getAttribute("aria-label")).toContain("4.5");
  });
});
