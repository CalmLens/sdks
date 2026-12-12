import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { beforeEach, test } from "node:test";
import * as plugin from "../library.js";
import { mockCalmLens, signedHeaders, statusEvent } from "./helpers.js";

const SECRET = "whsec_test";
const ADMIN = 1;

/** An in-memory NodeBB: the core modules the plugin uses, with what it did to posts. */
let nodebb;
let mock;

beforeEach(() => {
  mock = mockCalmLens();
  plugin.client.connect = () => mock;
  const uploads = mkdtempSync(join(tmpdir(), "calmlens-nodebb-"));
  mkdirSync(join(uploads, "files"));
  const objects = new Map();
  const actions = [];
  const modules = {
    "./src/meta": { settings: { get: async () => nodebb.settings } },
    "./src/database": {
      getObject: async (key) => objects.get(key) ?? null,
      setObject: async (key, value) => void objects.set(key, { ...objects.get(key), ...value }),
      getObjectField: async (key, field) => objects.get(key)?.[field] ?? null,
      delete: async (key) => void objects.delete(key),
    },
    "./src/user": { isAdminOrGlobalMod: async (uid) => uid === ADMIN },
    "./src/topics": { getTopicField: async (tid) => nodebb.mainPids[tid] ?? null },
    "./src/posts": {
      delete: async (pid) => void actions.push(["delete", pid]),
      restore: async (pid) => {
        actions.push(["restore", pid]);
        await plugin.postRestored({ post: { pid } });
      },
      submitFromQueue: async (id) => {
        actions.push(["submit", id]);
        await plugin.queueSubmitted({ data: { id, pid: 50 } });
      },
    },
    nconf: { get: () => uploads },
  };
  nodebb = {
    settings: { apiKey: "key", projectId: "project", webhookSecret: SECRET },
    mainPids: {},
    uploads,
    actions,
    require: (path) => modules[path],
  };
  globalThis.nodebb = nodebb;
});

const decisions = () => mock.callsTo("assets.decide").map((call) => call.body.decision);

/** Posts a new topic as NodeBB would: the queue check, then creating or queueing it. */
const post = async (data, { pid = 10, queueId = "topic-1" } = {}) => {
  const { shouldQueue } = await plugin.shouldQueue({ shouldQueue: false, uid: data.uid, data });
  if (shouldQueue) await plugin.queueSaved({ id: queueId, uid: data.uid, type: "topic", data });
  else await plugin.postCreate({ post: { pid, uid: data.uid, content: data.content }, data });
  return shouldQueue;
};

test("every hook in plugin.json names one of the plugin's functions", () => {
  const { hooks } = JSON.parse(readFileSync(new URL("../plugin.json", import.meta.url), "utf8"));
  // NodeBB looks each method up by name on the module it requires.
  const exports = { ...plugin };
  for (const { hook, method } of hooks) assert.equal(typeof exports[method], "function", hook);
});

test("queues a new topic CalmLens blocks, and records a moderator accepting it", async () => {
  assert.equal(await post({ uid: 5, cid: 1, title: "Hi", content: "this is blocked" }), true);
  await plugin.queueSubmitted({ data: { id: "topic-1", pid: 20 } });
  assert.deepEqual(decisions(), ["allowed"]);
  const [asset] = (await mock.assets.list({})).items;
  assert.match(asset.externalId, /^nodebb-post-20-text-[0-9a-f]{16}$/);
});

test("records a moderator rejecting a queued post", async () => {
  await post({ uid: 5, cid: 1, title: "Hi", content: "this is blocked" });
  await plugin.queueRemoved({ data: { id: "topic-1" } });
  assert.deepEqual(decisions(), ["blocked"]);
});

test("posts content CalmLens allows and links its asset to the post", async () => {
  assert.equal(
    await post({ uid: 5, cid: 1, title: "Hi", content: "a kind topic" }, { pid: 12 }),
    false,
  );
  const [asset] = (await mock.assets.list({})).items;
  assert.match(asset.externalId, /^nodebb-post-12-text-[0-9a-f]{16}$/);
  assert.equal(asset.authorId, "nodebb-user-5");
});

test("checks moderators' posts only when the setting says so", async () => {
  assert.equal(await post({ uid: ADMIN, cid: 1, content: "this is blocked" }), false);
  assert.deepEqual(mock.calls, []);
  nodebb.settings.checkModerators = "on";
  assert.equal(await post({ uid: ADMIN, cid: 1, content: "this is blocked" }), true);
});

test("checks images uploaded to the forum, and nothing outside its uploads", async () => {
  writeFileSync(join(nodebb.uploads, "files", "cat.png"), "png, blocked");
  // A file beside the uploads folder, which a link with `..` would otherwise reach.
  writeFileSync(`${nodebb.uploads}-secret.png`, "png, blocked");
  const outside = `![x](/assets/uploads/files/../../${basename(nodebb.uploads)}-secret.png)`;
  assert.equal(await post({ uid: 5, cid: 1, content: outside }), false);
  assert.equal(
    await post({ uid: 5, cid: 1, content: "![cat](/assets/uploads/files/cat.png)" }),
    true,
  );
  assert.equal(mock.callsTo("assets.classify").length, 1);
});

test("deletes an edit CalmLens blocks and restores the post once the edit is fixed", async () => {
  await post({ uid: 5, cid: 1, content: "fine words" }, { pid: 10 });
  const edit = (newContent) =>
    plugin.postEdited({ post: { pid: 10, tid: 3, uid: 5, changed: true, newContent } });
  nodebb.mainPids[3] = 10;
  await edit("now blocked");
  await edit("fine again");
  assert.deepEqual(nodebb.actions, [
    ["delete", 10],
    ["restore", 10],
  ]);
  // The plugin restoring the post isn't a moderator's approval.
  assert.deepEqual(decisions(), []);
});

test("records a moderator restoring a post CalmLens held", async () => {
  await post({ uid: 5, cid: 1, content: "fine words" }, { pid: 10 });
  await plugin.postEdited({
    post: { pid: 10, tid: 3, uid: 5, changed: true, newContent: "blocked" },
  });
  await plugin.postRestored({ post: { pid: 10 } });
  assert.deepEqual(decisions(), ["allowed"]);
});

test("applies a reviewer's decision from a signed webhook", async () => {
  await post({ uid: 5, cid: 1, content: "this is blocked" }, { queueId: "topic-7" });
  const [asset] = (await mock.assets.list({})).items;
  await mock.decide(asset.id, "allowed");
  const body = statusEvent("asset.allowed", asset.id);
  assert.equal(await plugin.webhook(body, signedHeaders(body, "whsec_other")), 401);
  assert.deepEqual(nodebb.actions, []);
  assert.equal(await plugin.webhook(body, signedHeaders(body, SECRET)), 204);
  assert.deepEqual(nodebb.actions, [["submit", "topic-7"]]);
  // Posting it on the reviewer's decision isn't recorded as a moderator's approval.
  assert.deepEqual(decisions(), []);
  const linked = await mock.assets.retrieve({ assetId: asset.id });
  assert.match(linked.externalId, /^nodebb-post-50-text-/);
});

test("refuses webhooks until a signing secret is set, and ignores test sends", async () => {
  const body = statusEvent("asset.blocked", "asset_1", [{ key: "test", value: true }]);
  assert.equal(await plugin.webhook(body, signedHeaders(body, SECRET)), 204);
  assert.deepEqual(mock.calls, []);
  nodebb.settings.webhookSecret = "";
  assert.equal(await plugin.webhook(body, signedHeaders(body, SECRET)), 503);
});

test("finds a post's uploaded files and their image types", () => {
  const content =
    "![a](/assets/uploads/files/2026/cat-resized.png) [b](/assets/uploads/files/notes.pdf)";
  assert.deepEqual(plugin.uploadPaths(content), ["/files/2026/cat.png", "/files/notes.pdf"]);
  assert.equal(plugin.imageTypeOf("/files/2026/cat.PNG"), "image/png");
  assert.equal(plugin.imageTypeOf("/files/notes.pdf"), null);
});

test("reads the admin page's settings", () => {
  assert.deepEqual(
    plugin.readSettings({ apiKey: " key ", checkImages: "off", holdUndecided: "on" }),
    {
      apiKey: "key",
      projectId: "",
      siteId: "",
      webhookSecret: "",
      checkImages: false,
      holdUndecided: true,
      checkModerators: false,
    },
  );
});
