// The moderation flow, independent of NodeBB: checks posts, applies CalmLens decisions and records
// moderators' decisions. A post is an item `post:<pid>`; a post waiting in NodeBB's post queue,
// which has no post ID yet, is `queue:<queue id>`.
//
// `store` keeps each item's parts and whether CalmLens holds it: get(item), set(item, record),
// move(from, to), itemOf(assetId). `board` holds and releases items in NodeBB.

import { createHash } from "node:crypto";
import { CalmLensError } from "calmlens";
import {
  authorIdOf,
  deciding,
  externalIdOf,
  heldAssetIds,
  keyOf,
  postIdOf,
  textAssetIds,
  textKey,
  uploadKey,
} from "./parts.js";

export const IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/avif",
  "image/heic",
  "image/heif",
  "image/bmp",
  "image/tiff",
]);

export const MAX_IMAGES = 20;
const MAX_IMAGE_BYTES = 64 * 1024 * 1024;

export const STATUS_EVENTS = [
  "asset.allowed",
  "asset.limited",
  "asset.age-restricted",
  "asset.blocked",
  "asset.purged",
];

// Errors that mean CalmLens can't record a moderator's decision, which stands in NodeBB anyway.
const UNRECORDABLE_REVIEWS = new Set([
  "asset/decision-unchanged",
  "asset/processing",
  "asset/decision-not-allowed",
  "asset/content-purged",
]);
const DUPLICATE_EXTERNAL_ID = "asset/duplicate-external-id";

export const postItem = (pid) => `post:${pid}`;
export const queueItem = (id) => `queue:${id}`;
const pidOf = (item) => (item.startsWith("post:") ? Number(item.slice(5)) : null);

export class Workflow {
  /**
   * @param {object} options
   * @param {{ apiKey: string, projectId: string, checkImages?: boolean, holdUndecided?: boolean }} options.settings
   * @param {(settings: object) => import("calmlens/server").CalmLensServerClient} options.connect
   * @param {object} options.store
   * @param {{ hold(item: string): Promise<void>, release(item: string): Promise<void> }} options.board
   */
  constructor({ settings, connect, store, board }) {
    this.settings = settings;
    this.connect = connect;
    this.store = store;
    this.board = board;
  }

  get isConfigured() {
    return Boolean(this.settings.apiKey && this.settings.projectId);
  }

  get #client() {
    this.client ??= this.connect(this.settings);
    return this.client;
  }

  /**
   * Checks a post's text and images, reusing the parts of `before` whose content didn't change.
   * Null when the plugin isn't configured. When CalmLens can't be reached, the post keeps its
   * previous parts, held if they were or if undecided posts are held.
   *
   * @param {{ pid?: number, uid: number, text: string, images?: { name: string, type: string, bytes?: Uint8Array, file?: Blob }[], context?: string[], before?: object }} post
   * @returns {Promise<{ parts: object, held: boolean } | null>}
   */
  async check({ pid, uid, text, images = [], context = [], before = {} }) {
    if (!this.isConfigured) return null;
    const holdPending = Boolean(this.settings.holdUndecided);
    try {
      if (
        this.settings.checkImages !== false &&
        (images.length > MAX_IMAGES ||
          images.reduce((total, image) => total + (image.file?.size ?? image.bytes.byteLength), 0) >
            MAX_IMAGE_BYTES)
      ) {
        // Hold the entire post. Never approve a subset of its attachments.
        return { parts: {}, held: true };
      }
      const parts = {};
      if (text.trim() !== "") {
        const key = textKey(text);
        parts[key] =
          before[key] ??
          (await this.#upload(pid, key, uid, (params) =>
            this.#client.text.classify({
              text,
              ...params,
              ...(context.length > 0 && {
                context: { items: context.map((assetId) => ({ assetId })) },
              }),
            }),
          ));
      }
      for (const image of this.settings.checkImages === false ? [] : images) {
        if (!IMAGE_TYPES.has(image.type)) continue;
        // openAsBlob checks the file for changes on each read. Hash and upload
        // the same snapshot, one file at a time.
        let key;
        if (image.file) {
          const hash = createHash("sha256");
          try {
            for await (const chunk of image.file.stream()) hash.update(chunk);
          } catch {
            // A changed or unreadable local file cannot inherit an earlier decision.
            return { parts: {}, held: true };
          }
          key = `upload:${hash.digest("hex").slice(0, 16)}`;
        } else key = uploadKey(image.bytes);
        if (parts[key]) continue;
        parts[key] =
          before[key] ??
          (await this.#upload(pid, key, uid, (params) =>
            this.#client.assets.classify({
              name: image.name,
              content: image.file ?? new Blob([image.bytes], { type: image.type }),
              ...params,
            }),
          ));
      }
      return { parts, held: heldAssetIds(parts, holdPending).length > 0 };
    } catch (error) {
      if (!isCalmLensError(error)) throw error;
      return { parts: before, held: holdPending || heldAssetIds(before).length > 0 };
    }
  }

  /** Stores a checked item's parts; for a post, also names its assets after it. */
  async saved(item, check) {
    await this.store.set(item, check);
    const pid = pidOf(item);
    if (pid === null) return;
    try {
      for (const [key, { assetId }] of Object.entries(check.parts)) {
        try {
          await this.#client.assets.update({ assetId, externalId: externalIdOf(pid, key) });
        } catch (error) {
          // Already linked, as when a queued post is submitted again.
          if (error?.code !== DUPLICATE_EXTERNAL_ID) throw error;
        }
      }
    } catch (error) {
      if (!isCalmLensError(error)) throw error;
    }
  }

  /** Moves a queued post's record to the post NodeBB created from it, and links its assets. */
  async submitted(queueId, pid) {
    const record = await this.store.get(queueItem(queueId));
    if (!record) return null;
    await this.store.move(queueItem(queueId), postItem(pid));
    await this.saved(postItem(pid), record);
    return record;
  }

  /** The text assets of earlier posts a reply is read with: the topic's first post. */
  async contextOf(pids) {
    const ids = [];
    for (const pid of new Set(pids)) {
      const record = await this.store.get(postItem(pid));
      if (record) ids.push(...textAssetIds(record.parts));
    }
    return ids;
  }

  /**
   * Applies an asset's current decision, from a webhook, to its item: holds a published post that
   * is now held, and publishes an item CalmLens held once nothing holds it. Throws when CalmLens
   * can't be reached, so the webhook delivery is retried.
   */
  async applyDecision(assetId) {
    if (!this.isConfigured) return;
    const asset = await this.#client.assets.retrieve({ assetId });
    const pid = postIdOf(asset.externalId);
    if (asset.externalId && pid === null) return;
    const item = pid === null ? await this.store.itemOf(assetId) : postItem(pid);
    const record = item && (await this.store.get(item));
    if (!record || keyOf(record.parts, assetId) === undefined) return;
    const parts = deciding(record.parts, [assetId], asset.classification.moderation.decision);
    const held = heldAssetIds(parts, Boolean(this.settings.holdUndecided)).length > 0;
    await this.store.set(item, { parts, held });
    if (held && !record.held) await this.board.hold(item);
    else if (!held && record.held) await this.board.release(item);
  }

  /**
   * Records a moderator's decision on an item CalmLens held: approving allows its held parts,
   * rejecting blocks them. Throws when CalmLens can't be reached.
   */
  async reviewed(item, approved, note) {
    if (!this.isConfigured) return;
    const record = await this.store.get(item);
    if (!record?.held) return;
    const held = heldAssetIds(record.parts, Boolean(this.settings.holdUndecided));
    const decision = approved ? "allowed" : "blocked";
    await this.store.set(item, {
      parts: approved ? deciding(record.parts, held, "allowed") : record.parts,
      held: false,
    });
    for (const assetId of held) {
      try {
        await this.#client.assets.decide(
          { assetId, decision, note },
          { idempotencyKey: `nodebb-review-${assetId}-${decision}` },
        );
      } catch (error) {
        if (!UNRECORDABLE_REVIEWS.has(error?.code)) throw error;
      }
    }
  }

  async #upload(pid, key, uid, upload) {
    const params = { authorId: authorIdOf(uid) };
    if (pid != null) params.externalId = externalIdOf(pid, key);
    let asset;
    try {
      asset = await upload(params);
    } catch (error) {
      if (!params.externalId || error?.code !== DUPLICATE_EXTERNAL_ID) throw error;
      // Checked already, as when an edit is saved twice.
      asset = await this.#client.assets.retrieveByExternalId({ externalId: params.externalId });
    }
    return { assetId: asset.id, decision: asset.classification.moderation.decision ?? null };
  }
}

const isCalmLensError = (error) => error instanceof CalmLensError;
