import { describe, expect, it } from "bun:test";
import { decodeClientToken } from "../src/contract/ClientToken.js";
import { CalmLensReviewsElement } from "../src/reviews/Elements";
import { CalmLensServerClient } from "../src/server";
import { reportWidgetLoadError } from "../src/ui/comments/Api";
import { renderReviewsPreview } from "../src/ui/reviews/Preview";
import { reviewsJsonLd } from "../src/ui/reviews/Summaries";

const API_KEY = "clsk_use_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHabcdef";

describe("clientTokens.sign author.verified", () => {
  it("encodes boolean and per-thread verified claims", async () => {
    const client = new CalmLensServerClient({ apiKey: API_KEY, projectId: "project-1" });

    const allVerified = await client.clientTokens.sign({
      author: { id: "user-1", name: "Ada", verified: true },
    });
    expect(decodeClientToken(allVerified.token)?.claims.a?.v).toBe(true);

    const scoped = await client.clientTokens.sign({
      author: { id: "user-2", name: "Grace", verified: ["sku-1", "sku-2"] },
    });
    expect(decodeClientToken(scoped.token)?.claims.a?.v).toEqual(["sku-1", "sku-2"]);
  });

  it("rejects more than 50 verified thread keys or invalid verified values", async () => {
    const client = new CalmLensServerClient({ apiKey: API_KEY, projectId: "project-1" });
    const tooMany = Array.from({ length: 51 }, (_, index) => `sku-${index}`);
    await expect(
      client.clientTokens.sign({
        author: { id: "user-1", name: "Ada", verified: tooMany },
      }),
    ).rejects.toMatchObject({ code: "sdk/invalid-argument" });

    await expect(
      client.clientTokens.sign({
        author: { id: "user-1", name: "Ada", verified: [""] },
      }),
    ).rejects.toMatchObject({ code: "sdk/invalid-argument" });

    await expect(
      client.clientTokens.sign({
        author: { id: "user-1", name: "Ada", verified: "yes" as never },
      }),
    ).rejects.toMatchObject({ code: "sdk/invalid-argument" });
  });
});

describe("renderReviewsPreview", () => {
  it("escapes author, title and body while rendering rating stars and verified badge", () => {
    const html = renderReviewsPreview({
      thread: {
        postCount: 2,
        ratingSummary: {
          count: 2,
          average: 4.5,
          counts: { "1": 0, "2": 0, "3": 0, "4": 1, "5": 1 },
        },
      },
      posts: [
        {
          id: "post_1",
          author: { name: "<script>alert(1)</script>" },
          title: "<b>Great</b>",
          body: "Works well & feels solid.",
          rating: 5,
          verified: true,
          status: "published",
        },
        {
          id: "post_2",
          author: { name: "Hidden" },
          title: "Removed title",
          body: null,
          rating: 1,
          verified: false,
          status: "removed",
        },
      ],
    });

    expect(html).toContain("4.5");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("&lt;b&gt;Great&lt;/b&gt;");
    expect(html).toContain("Works well &amp; feels solid.");
    expect(html).toContain('data-cl-part="review-verified"');
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("Removed title");
  });
});

describe("reviewsJsonLd", () => {
  it("returns null when there are no ratings and valid AggregateRating when populated", () => {
    expect(
      reviewsJsonLd({ count: 0, average: 0, counts: { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 } }),
    ).toBeNull();

    const summary = {
      count: 12,
      average: 4.3,
      counts: { "1": 1, "2": 0, "3": 1, "4": 3, "5": 7 },
    };
    expect(reviewsJsonLd(summary)).toEqual({
      "@context": "https://schema.org",
      "@type": "AggregateRating",
      ratingValue: 4.3,
      reviewCount: 12,
      bestRating: 5,
      worstRating: 1,
    });

    expect(
      reviewsJsonLd(
        { thread: { ratingSummary: summary } as never },
        { name: "Kettle Pro", url: "https://shop.example/kettle" },
      ),
    ).toEqual({
      "@context": "https://schema.org",
      "@type": "Product",
      name: "Kettle Pro",
      url: "https://shop.example/kettle",
      aggregateRating: {
        "@type": "AggregateRating",
        ratingValue: 4.3,
        reviewCount: 12,
        bestRating: 5,
        worstRating: 1,
      },
    });
  });
});

describe("CalmLensReviewsElement upgrade lifecycle", () => {
  it("ignores attributeChangedCallback before connectedCallback", () => {
    const el = new CalmLensReviewsElement() as CalmLensReviewsElement & {
      isConnected: boolean;
      getAttribute: (name: string) => string | null;
    };
    const attrs = new Map([
      ["project-id", "proj_1"],
      ["thread", "product-1"],
    ]);
    el.isConnected = false;
    el.getAttribute = (name) => attrs.get(name) ?? null;
    expect(() => el.attributeChangedCallback()).not.toThrow();
  });
});

describe("reportWidgetLoadError", () => {
  it("uses the widget name when logging errors", () => {
    const warnings: string[] = [];
    const originalWarn = console.warn;
    console.warn = (message: string) => {
      warnings.push(String(message));
    };
    try {
      const failure = reportWidgetLoadError(
        new Error("offline"),
        "couldn't load",
        undefined,
        "reviews",
      );
      expect(failure.code).toBe("sdk/network-error");
      expect(warnings[0]).toContain("CalmLens reviews couldn't load:");
    } finally {
      console.warn = originalWarn;
    }
  });
});
