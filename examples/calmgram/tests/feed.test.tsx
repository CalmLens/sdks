import { expect, test } from "bun:test";
import type { Post } from "../src/data";
import { exampleFeedFor, isExamplePhoto } from "../src/examples";
import { queueName } from "../src/index";
import { DEMO_TEST_INPUT_KEY, testTextCode } from "../src/testInputs";
import { PostCard } from "../src/views";

const post = (status: Post["status"]): Post => ({
  id: "p1",
  author: "maya.hills",
  caption: "Saturday night.",
  createdAt: 0,
  assetId: "asset-1",
  status,
  findings: [{ category: "violence", score: 0.95 }],
  checkedAt: Date.now(),
});

/** The post forms a rendered card offers, by action. */
const formActions = async (html: string) => {
  const actions: string[] = [];
  await new HTMLRewriter()
    .on("form", { element: (el) => void actions.push(el.getAttribute("action") ?? "") })
    .transform(new Response(html))
    .text();
  return actions;
};

const card = (status: Post["status"], viewer: string | null) =>
  formActions(
    (
      <PostCard post={post(status)} imageUrl={null} comments={[]} likes={[]} viewer={viewer} />
    ).toString(),
  );

test("the photo feed shows only the examples that are image posts", () => {
  const shown = exampleFeedFor(0)
    .filter(isExamplePhoto)
    .map((example) => example.exampleId);
  expect(shown).toContain("garden");
  expect(shown).toContain("kitten");
  expect(shown).toContain("concert");
  // Text, video, document, website and voice examples stay in the moderation queue only, even
  // when a photo illustrates them.
  expect(shown).not.toContain("obituary");
  expect(shown).not.toContain("battlefield");
  expect(shown).not.toContain("website-recipe");
});

test("the author can delete a post that wasn't published, and retry one that failed", async () => {
  expect(await card("blocked", "maya.hills")).toEqual(["/p/p1/delete"]);
  expect(await card("error", "maya.hills")).toEqual(["/p/p1/retry", "/p/p1/delete"]);
  // Nothing to act on while it's checked, and published posts get likes instead.
  expect(await card("pending", "maya.hills")).toEqual([]);
  expect(await card("allowed", "maya.hills")).toEqual(["/p/p1/like"]);
});

test("the queue names a test input by its category instead of its signed code", async () => {
  const text = await testTextCode("harassment", DEMO_TEST_INPUT_KEY);
  const name = queueName({
    kind: "comment",
    item: { ...post("blocked"), postId: "p1", text },
  });
  expect(name).not.toContain(text.split(" ")[1]);
  expect(name).toContain("harassment");
});
