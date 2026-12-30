import assert from "node:assert/strict";
import { openAsBlob } from "node:fs";
import { mkdtemp, rm, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { CalmLensServerClient } from "calmlens/server";
import { externalIdOf, textKey } from "../lib/parts.js";
import { postItem, queueItem, Workflow } from "../lib/workflow.js";
import { MemoryStore, mockCalmLens, recordingBoard } from "./helpers.js";

const setup = (settings = {}) => {
  const mock = mockCalmLens();
  const store = new MemoryStore();
  const board = recordingBoard();
  const flow = new Workflow({
    settings: { apiKey: "key", projectId: "project", ...settings },
    connect: () => mock,
    store,
    board,
  });
  return { mock, store, board, flow };
};

const decisionOf = async (mock, assetId) =>
  (await mock.assets.retrieve({ assetId })).classification.moderation.decision;

test("holds a new post CalmLens blocks, naming its author", async () => {
  const { mock, flow } = setup();
  const check = await flow.check({ uid: 5, text: "this is blocked" });
  assert.equal(check.held, true);
  const [part] = Object.values(check.parts);
  const asset = await mock.assets.retrieve({ assetId: part.assetId });
  assert.equal(asset.authorId, "nodebb-user-5");
  assert.equal(asset.externalId, null);
  assert.equal((await flow.check({ uid: 5, text: "a kind reply" })).held, false);
});

test("checks nothing until the API key and project are set", async () => {
  const { mock, flow } = setup({ apiKey: "" });
  assert.equal(await flow.check({ uid: 5, text: "this is blocked" }), null);
  assert.deepEqual(mock.calls, []);
});

test("holds undecided posts only when the setting says so", async () => {
  assert.equal((await setup().flow.check({ uid: 5, text: "pending" })).held, false);
  assert.equal(
    (await setup({ holdUndecided: true }).flow.check({ uid: 5, text: "pending" })).held,
    true,
  );
});

test("checks images by their type, unless image checks are off", async () => {
  const blocked = {
    name: "a.png",
    type: "image/png",
    bytes: new TextEncoder().encode("png, blocked"),
  };
  const pdf = { ...blocked, name: "a.pdf", type: "application/pdf" };
  assert.equal((await setup().flow.check({ uid: 5, text: "look", images: [blocked] })).held, true);
  assert.equal((await setup().flow.check({ uid: 5, text: "look", images: [pdf] })).held, false);
  const off = setup({ checkImages: false });
  assert.equal((await off.flow.check({ uid: 5, text: "look", images: [blocked] })).held, false);
  assert.deepEqual(off.mock.callsTo("assets.classify"), []);
});

test("reads a reply with its context and an edit as its post", async () => {
  const { mock, flow } = setup();
  const first = await flow.check({ uid: 5, text: "the topic" });
  const [{ assetId }] = Object.values(first.parts);
  const reply = await flow.check({ pid: 11, uid: 6, text: "a reply", context: [assetId] });
  const asset = await mock.assets.retrieve({ assetId: Object.values(reply.parts)[0].assetId });
  assert.deepEqual(
    asset.context.items.map((item) => item.assetId),
    [assetId],
  );
  assert.equal(asset.externalId, externalIdOf(11, textKey("a reply")));
});

test("an edit checks only content that changed", async () => {
  const { mock, flow } = setup();
  const before = await flow.check({ pid: 10, uid: 5, text: "same words" });
  mock.clearCalls();
  const again = await flow.check({ pid: 10, uid: 5, text: "same words", before: before.parts });
  assert.deepEqual(again.parts, before.parts);
  assert.deepEqual(mock.callsTo("text.classify"), []);
  const changed = await flow.check({ pid: 10, uid: 5, text: "now blocked", before: before.parts });
  assert.equal(changed.held, true);
  assert.equal(Object.keys(changed.parts).length, 1);
});

test("keeps a post as it was checked when CalmLens can't be reached", async () => {
  const down = (settings) =>
    new Workflow({
      settings: { apiKey: "key", projectId: "project", ...settings },
      connect: () =>
        new CalmLensServerClient({
          apiKey: "key",
          projectId: "project",
          maxRetries: 0,
          fetch: async () => {
            throw new TypeError("fetch failed");
          },
        }),
      store: new MemoryStore(),
      board: recordingBoard(),
    });
  const before = { "text:0123456789abcdef": { assetId: "a1", decision: "blocked" } };
  assert.deepEqual(await down().check({ uid: 5, text: "new words" }), { parts: {}, held: false });
  assert.equal(
    (await down({ holdUndecided: true }).check({ uid: 5, text: "new words" })).held,
    true,
  );
  assert.deepEqual(await down().check({ pid: 1, uid: 5, text: "new words", before }), {
    parts: before,
    held: true,
  });
});

test("names a saved post's assets after it", async () => {
  const { mock, store, flow } = setup();
  const check = await flow.check({ uid: 5, text: "hello" });
  await flow.saved(postItem(10), check);
  const [[key, { assetId }]] = Object.entries(check.parts);
  assert.equal((await mock.assets.retrieve({ assetId })).externalId, externalIdOf(10, key));
  assert.deepEqual(await store.get(postItem(10)), check);
});

test("a queued post's record follows it to the post NodeBB creates", async () => {
  const { mock, store, flow } = setup();
  const check = await flow.check({ uid: 5, text: "this is blocked" });
  await flow.saved(queueItem("topic-1"), check);
  await flow.submitted("topic-1", 12);
  assert.equal(await store.get(queueItem("topic-1")), null);
  assert.deepEqual(await store.get(postItem(12)), check);
  const [[key, { assetId }]] = Object.entries(check.parts);
  assert.equal((await mock.assets.retrieve({ assetId })).externalId, externalIdOf(12, key));
});

test("a reviewer's later decisions release and hold posts", async () => {
  const { mock, store, board, flow } = setup();
  const held = await flow.check({ uid: 5, text: "this is blocked" });
  await flow.saved(postItem(10), held);
  const [heldAsset] = Object.values(held.parts);
  await mock.decide(heldAsset.assetId, "allowed");
  await flow.applyDecision(heldAsset.assetId);
  assert.equal((await store.get(postItem(10))).held, false);

  const shown = await flow.check({ uid: 5, text: "fine words" });
  await flow.saved(postItem(11), shown);
  const [shownAsset] = Object.values(shown.parts);
  await mock.decide(shownAsset.assetId, "blocked");
  await flow.applyDecision(shownAsset.assetId);
  assert.deepEqual(board.actions, [
    ["release", postItem(10)],
    ["hold", postItem(11)],
  ]);
});

test("a reviewer's decision on a queued post posts it", async () => {
  const { mock, board, flow } = setup();
  const held = await flow.check({ uid: 5, text: "this is blocked" });
  await flow.saved(queueItem("reply-2"), held);
  const [{ assetId }] = Object.values(held.parts);
  await mock.decide(assetId, "allowed");
  await flow.applyDecision(assetId);
  assert.deepEqual(board.actions, [["release", queueItem("reply-2")]]);
});

test("ignores decisions on assets that aren't posts", async () => {
  const { mock, board, flow } = setup();
  const other = await mock.text.classify({ text: "this is blocked", externalId: "comment-1" });
  await flow.applyDecision(other.id);
  assert.deepEqual(board.actions, []);
});

test("records moderators' decisions on posts CalmLens held", async () => {
  const { mock, store, flow } = setup();
  const approved = await flow.check({ uid: 5, text: "this is blocked" });
  await flow.saved(postItem(10), approved);
  await flow.reviewed(postItem(10), true, "Approved");
  const [approvedAsset] = Object.values(approved.parts);
  assert.equal(await decisionOf(mock, approvedAsset.assetId), "allowed");
  assert.equal((await store.get(postItem(10))).held, false);

  const rejected = await flow.check({ uid: 5, text: "also blocked" });
  await flow.saved(queueItem("topic-3"), rejected);
  await flow.reviewed(queueItem("topic-3"), false, "Rejected");
  const [rejectedAsset] = Object.values(rejected.parts);
  const decisions = mock.callsTo("assets.decide").map((call) => call.body.decision);
  assert.deepEqual(decisions, ["allowed", "blocked"]);
  assert.equal(await decisionOf(mock, rejectedAsset.assetId), "blocked");
});

test("doesn't record reviews of posts CalmLens didn't hold", async () => {
  const { mock, flow } = setup();
  await flow.saved(postItem(10), await flow.check({ uid: 5, text: "fine words" }));
  await flow.reviewed(postItem(10), false, "Rejected");
  assert.deepEqual(mock.callsTo("assets.decide"), []);
});

test("checks a file-backed attachment once and holds over-limit posts", async () => {
  const folder = await mkdtemp(join(tmpdir(), "nodebb-"));
  try {
    const path = join(folder, "photo.png");
    await writeFile(path, "blocked");
    const image = {
      name: "photo.png",
      type: "image/png",
      file: await openAsBlob(path, { type: "image/png" }),
    };
    const { flow, mock } = setup();
    const result = await flow.check({ uid: 5, text: "", images: [image, image] });
    assert.equal(result.held, true);
    assert.equal(Object.keys(result.parts).length, 1);
    assert.equal(mock.callsTo("assets.classify").length, 1);
    await writeFile(path, "changed file");
    assert.deepEqual(await flow.check({ uid: 5, text: "", images: [image] }), {
      held: true,
      parts: {},
    });
    await truncate(path, 33 * 1024 * 1024);
    const large = { ...image, file: await openAsBlob(path) };
    assert.deepEqual(await flow.check({ uid: 5, text: "", images: [large, large] }), {
      held: true,
      parts: {},
    });
    assert.deepEqual(await flow.check({ uid: 5, text: "", images: Array(21).fill(image) }), {
      held: true,
      parts: {},
    });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
