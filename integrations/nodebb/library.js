// The NodeBB plugin: NodeBB's hooks (plugin.json) over the moderation flow in lib/workflow.js.
// NodeBB's own modules come from `nodebb.require`, which NodeBB provides to plugins, and NodeBB
// finds each hook's method among the module's exports.

import { openAsBlob } from "node:fs";
import { extname, join, relative, resolve, sep } from "node:path";
import { CalmLensServerClient, isTestWebhookEvent, parseWebhookEvent } from "calmlens/server";
import { MAX_IMAGES, postItem, queueItem, STATUS_EVENTS, Workflow } from "./lib/workflow.js";

const core = (path) => globalThis.nodebb.require(path);

export const SETTINGS_KEY = "calmlens";
export const WEBHOOK_PATH = "/calmlens/webhook";
const VERSION = "0.80.3";

// Pending checks of posts NodeBB is about to create, from `filter:post.shouldQueue` to
// `filter:post.create`, by author and content: NodeBB passes neither hook's data to the other.
const pending = new Map();
const PENDING_MS = 10 * 60 * 1000;

// Items the plugin itself is releasing, so their restore or acceptance isn't recorded as a
// moderator's review.
const releasing = new Set();

const IMAGE_TYPES = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".heic": "image/heic",
  ".heif": "image/heif",
  ".bmp": "image/bmp",
  ".tif": "image/tiff",
  ".tiff": "image/tiff",
};

/** The uploaded files a post's Markdown links to, as paths under the uploads folder. */
export const uploadPaths = (content) => [
  ...new Set(
    [...String(content).matchAll(/\/assets\/uploads(\/files\/[^\s")@?#]+)/g)].map(([, path]) =>
      // NodeBB links resized copies as `<name>-resized.<ext>`; the original is checked.
      decodeURIComponent(path).replace(/-resized(\.\w+)$/, "$1"),
    ),
  ),
];

/** The image type of an uploaded file, from its extension, or null for other files. */
export const imageTypeOf = (path) => IMAGE_TYPES[extname(path).toLowerCase()] ?? null;

/** The text CalmLens reads for a post: with the topic title for a topic's first post. */
export const textOf = (content, title) =>
  title ? `${title}\n\n${content ?? ""}` : String(content ?? "");

/** The plugin's settings, from the admin page. Checkboxes are saved as `on`. */
export const readSettings = (saved = {}) => ({
  apiKey: String(saved.apiKey ?? "").trim(),
  projectId: String(saved.projectId ?? "").trim(),
  webhookSecret: String(saved.webhookSecret ?? "").trim(),
  checkImages: saved.checkImages !== "off",
  holdUndecided: saved.holdUndecided === "on",
  checkModerators: saved.checkModerators === "on",
});

/** How the plugin makes its SDK client; tests replace `connect` with a mock. */
export const client = {
  connect: (settings) =>
    new CalmLensServerClient({
      apiKey: settings.apiKey,
      projectId: settings.projectId,
      appInfo: { name: "nodebb-plugin-calmlens", version: VERSION },
    }),
};

async function settings() {
  return readSettings((await core("./src/meta").settings.get(SETTINGS_KEY)) ?? {});
}

const store = {
  key: (item) => `calmlens:item:${item}`,
  async get(item) {
    const record = await core("./src/database").getObject(store.key(item));
    return record?.parts ? { parts: JSON.parse(record.parts), held: record.held === "1" } : null;
  },
  async set(item, { parts, held }) {
    const db = core("./src/database");
    await db.setObject(store.key(item), { parts: JSON.stringify(parts), held: held ? "1" : "0" });
    const assets = Object.fromEntries(Object.values(parts).map(({ assetId }) => [assetId, item]));
    if (Object.keys(assets).length > 0) await db.setObject("calmlens:assets", assets);
  },
  async move(from, to) {
    const record = await store.get(from);
    if (!record) return;
    await store.set(to, record);
    await core("./src/database").delete(store.key(from));
  },
  async itemOf(assetId) {
    return (await core("./src/database").getObjectField("calmlens:assets", assetId)) ?? null;
  },
};

const board = {
  /** A published post CalmLens now holds is deleted, so members don't see it. */
  async hold(item) {
    if (item.startsWith("post:")) await core("./src/posts").delete(Number(item.slice(5)), 0);
  },
  /** A post CalmLens held is restored, and a queued one is posted. */
  async release(item) {
    releasing.add(item);
    try {
      if (item.startsWith("post:")) await core("./src/posts").restore(Number(item.slice(5)), 0);
      else await core("./src/posts").submitFromQueue(item.slice(6));
    } finally {
      releasing.delete(item);
    }
  },
};

async function workflow() {
  return new Workflow({ settings: await settings(), connect: client.connect, store, board });
}

/** Whether a member's posts are checked: moderators' only when the setting says so. */
async function checks(uid, current) {
  return current.checkModerators || !(await core("./src/user").isAdminOrGlobalMod(uid));
}

async function imagesOf(content) {
  const root = resolve(core("nconf").get("upload_path"));
  const images = [];
  for (const path of uploadPaths(content)) {
    const type = imageTypeOf(path);
    const file = resolve(join(root, path));
    if (!type || relative(root, file).startsWith(`..${sep}`)) continue;
    try {
      images.push({ name: path.split("/").pop(), type, file: await openAsBlob(file, { type }) });
      if (images.length > MAX_IMAGES) break; // One extra signals an over-limit post to the workflow.
    } catch {
      // A link to a file that isn't there is left to NodeBB.
    }
  }
  return images;
}

async function contextOf(flow, tid) {
  if (!tid) return [];
  const mainPid = await core("./src/topics").getTopicField(tid, "mainPid");
  return mainPid ? flow.contextOf([mainPid]) : [];
}

const note = (approved, where) =>
  `${approved ? "Approved" : "Rejected"} by a moderator in NodeBB (${where})`;

/** `static:app.load`: the webhook route and the admin page. */
export const load = async ({ router }) => {
  router.post(WEBHOOK_PATH, (req, res) => {
    webhook(req.rawBody ?? "", req.headers).then(
      (status) => res.sendStatus(status),
      () => res.sendStatus(500),
    );
  });
  core("./src/routes/helpers").setupAdminPageRoute(router, "/admin/plugins/calmlens", (req, res) =>
    res.render("admin/plugins/calmlens", { title: "CalmLens", webhookPath: WEBHOOK_PATH }),
  );
};

/** Applies a webhook delivery's decision; answers with the HTTP status. */
export const webhook = async (payload, headers) => {
  const current = await settings();
  if (!current.webhookSecret) return 503;
  let event;
  try {
    event = await parseWebhookEvent({ payload, headers, secret: current.webhookSecret });
  } catch {
    return 401;
  }
  if (
    !isTestWebhookEvent(event) &&
    STATUS_EVENTS.includes(event.type) &&
    event.resource?.kind === "asset"
  )
    await (await workflow()).applyDecision(event.resource.id);
  return 204;
};

export const adminNavigation = async (header) => {
  header.plugins.push({ route: "/plugins/calmlens", icon: "fa-shield", name: "CalmLens" });
  return header;
};

/** `filter:post.shouldQueue`: checks a new topic or reply, and queues it when CalmLens holds it. */
export const shouldQueue = async (hookData) => {
  const { uid, data } = hookData;
  if (data.fromQueue || Object.hasOwn(data, "crosspostCid")) return hookData;
  const flow = await workflow();
  if (!flow.isConfigured || !(await checks(uid, flow.settings))) return hookData;
  const check = await flow.check({
    uid,
    text: textOf(data.content, data.title),
    images: await imagesOf(data.content),
    context: await contextOf(flow, data.tid),
  });
  if (!check) return hookData;
  // Saved with a queued post, for `action:post-queue.save` and the moderator's decision.
  data.calmlens = check;
  pending.set(`${uid}\n${data.content}`, { check, expires: Date.now() + PENDING_MS });
  return check.held ? { ...hookData, shouldQueue: true } : hookData;
};

/** `filter:post.create`: stores the check of a post NodeBB is creating without queueing it. */
export const postCreate = async (hookData) => {
  const now = Date.now();
  for (const [key, { expires }] of pending) if (expires < now) pending.delete(key);
  const key = `${hookData.post.uid}\n${hookData.data?.content ?? hookData.post.content}`;
  const entry = pending.get(key);
  if (entry && !hookData.data?.fromQueue) {
    pending.delete(key);
    await (await workflow()).saved(postItem(hookData.post.pid), entry.check);
  }
  return hookData;
};

/** `action:post-queue.save`: remembers which queued post an asset belongs to. */
export const queueSaved = async ({ id, data }) => {
  if (data?.calmlens) {
    pending.delete(`${data.uid}\n${data.content}`);
    await (await workflow()).saved(queueItem(id), data.calmlens);
  }
};

/** `action:post-queue:submitFromQueue`: a queued post was posted, by a moderator or a release. */
export const queueSubmitted = async ({ data }) => {
  if (!data?.pid) return;
  const flow = await workflow();
  const record = await flow.submitted(data.id, data.pid);
  if (record && !releasing.has(queueItem(data.id)))
    await flow.reviewed(postItem(data.pid), true, note(true, `post ${data.pid}`));
};

/** `action:post-queue:removeFromQueue`: a moderator rejected a queued post. */
export const queueRemoved = async ({ data }) => {
  if (data?.id)
    await (await workflow()).reviewed(queueItem(data.id), false, note(false, "post queue"));
};

/** `action:post.edit`: checks an edited post, deleting it when CalmLens holds it. */
export const postEdited = async ({ post }) => {
  if (!post?.changed) return;
  const flow = await workflow();
  if (!flow.isConfigured || !(await checks(post.uid, flow.settings))) return;
  const item = postItem(post.pid);
  const before = await store.get(item);
  const mainPid = Number(await core("./src/topics").getTopicField(post.tid, "mainPid"));
  const isMain = mainPid === Number(post.pid);
  const check = await flow.check({
    pid: post.pid,
    uid: post.uid,
    text: textOf(post.newContent, isMain ? post.topic?.title : undefined),
    images: await imagesOf(post.newContent),
    context: isMain ? [] : await flow.contextOf([mainPid]),
    before: before?.parts,
  });
  if (!check) return;
  await store.set(item, check);
  const wasHeld = Boolean(before?.held);
  if (check.held && !wasHeld) await board.hold(item);
  else if (!check.held && wasHeld) await board.release(item);
};

/** `action:post.restore`: a moderator restored a post CalmLens held. */
export const postRestored = async ({ post }) => {
  const item = postItem(post.pid);
  if (!releasing.has(item))
    await (await workflow()).reviewed(item, true, note(true, `post ${post.pid}`));
};

/** `action:posts.purge`: a moderator purged posts, rejecting any CalmLens held. */
export const postsPurged = async ({ posts }) => {
  const flow = await workflow();
  for (const post of posts ?? [])
    await flow.reviewed(postItem(post.pid), false, note(false, `post ${post.pid}`));
};
