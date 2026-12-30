import type { Asset, CalmLensServerClient } from "calmlens/server";
import { ConversationMemory } from "./ConversationMemory.ts";
import { imageParts, needsParts } from "./ImageDownload.ts";
import { DECISIONS, type Decision, type ModerationSettings } from "./Settings.ts";

/**
 * The parts of `CalmLensServerClient` the moderator uses, so a test can pass the SDK's mock
 * client and an integration can pass its own copy of the SDK.
 */
export interface ModerationClient {
  text: Pick<CalmLensServerClient["text"], "classify">;
  assets: Partial<Pick<CalmLensServerClient["assets"], "uploadPart">> &
    Pick<
      CalmLensServerClient["assets"],
      "create" | "completeBundle" | "waitForDecision" | "retrieveByExternalId"
    >;
}

/** An image in a chat message: a URL CalmLens can fetch, or a way to read its bytes. */
export interface ChatImage {
  /** Unique within its message, such as an attachment ID. */
  id: string;
  name: string;
  /** Platform file size, when the download has no decoded length. */
  sizeInBytes?: number;
  /**
   * A URL CalmLens can fetch without credentials. Leave it unset when the URL carries a secret,
   * such as a bot token, and give `load` instead.
   */
  url?: string;
  /** Reads the image, for one CalmLens can't fetch itself. */
  load?: (signal: AbortSignal) => Promise<{
    data: Uint8Array | ReadableStream<Uint8Array>;
    type: string;
    sizeInBytes?: number;
  }>;
}

/** A chat message, as an integration hands it to the moderator. */
export interface ChatMessage {
  /** The platform's message ID, unique on the platform (or within `conversationId`'s app). */
  id: string;
  /**
   * The conversation the message belongs to: a thread when it's in one, else its channel or
   * room. Earlier messages of the same conversation are sent as context.
   */
  conversationId: string;
  /** The platform's ID for the author, sent as CalmLens's `authorId`. */
  authorId: string;
  text: string;
  images: readonly ChatImage[];
  /** A link to the message, which reviewers see as the asset's external URL. Optional. */
  url?: string;
  /** Whether this is an edit of a message moderated before, which replaces its assets. */
  edited?: boolean;
}

/**
 * What to do with a message. `deliver` and `remove` are final; `reason` says why:
 * - `decision`: CalmLens's decision (`decision`), checked against the remove list;
 * - `author`: the author is suspended or banned in CalmLens (`author`);
 * - `failure`: a check failed, ran out of time or is still pending, and the failure mode decided;
 * - `empty`: nothing to check, such as a message with only a sticker.
 */
export interface Verdict {
  action: "deliver" | "remove";
  reason: "decision" | "author" | "failure" | "empty";
  /**
   * CalmLens's decision for the message (or its bundle), or `null` when none landed. A decision
   * newer than this package is passed through, and removes the message.
   */
  decision: Decision | (string & {}) | null;
  /** Whether CalmLens is waiting for a reviewer on the message or bundle. */
  pendingReview: boolean;
  /** The author's CalmLens status, when it isn't `active`. */
  author: { status: "watched" | "suspended" | "banned"; statusUntil: number | null } | null;
  /** The CalmLens asset IDs for the message (its text asset or bundle), in the portal and review queue. */
  assetIds: string[];
  /** The error, for `failure` verdicts caused by one. */
  error?: unknown;
}

export interface ModeratorOptions {
  client: ModerationClient;
  settings: Pick<
    ModerationSettings,
    "timeoutMs" | "failureMode" | "removeDecisions" | "contextMessages" | "moderateImages"
  > &
    Partial<Pick<ModerationSettings, "uploaderId">>;
  /** Prefixed to every external ID, such as `discord:`, so platforms never collide. */
  externalIdPrefix: string;
  /** How many conversations to remember for context. Defaults to 10,000. */
  conversations?: number;
}

const isSettled = (asset: Asset): boolean =>
  asset.classification.status === "completed" || asset.classification.status === "failed";

const isCode = (error: unknown, code: string): boolean =>
  typeof error === "object" && error !== null && (error as { code?: unknown }).code === code;

/** Moderates chat messages with CalmLens, one call per message. */
export class Moderator {
  readonly #client: ModerationClient;
  readonly #settings: ModeratorOptions["settings"];
  readonly #prefix: string;
  readonly #memory: ConversationMemory;

  constructor(options: ModeratorOptions) {
    this.#client = options.client;
    this.#settings = options.settings;
    this.#prefix = options.externalIdPrefix;
    this.#memory = new ConversationMemory(
      options.settings.contextMessages,
      options.conversations ?? 10_000,
    );
  }

  /**
   * Checks a message's text and images together, within the timeout, and says whether to
   * deliver or remove it. Never throws: failures become `failure` verdicts.
   */
  async moderate(
    message: ChatMessage,
    options: { /** Overrides the settings' timeout for this message. */ timeoutMs?: number } = {},
  ): Promise<Verdict> {
    const timeoutMs = options.timeoutMs ?? this.#settings.timeoutMs;
    const text = message.text.trim();
    const images = this.#settings.moderateImages ? message.images : [];
    if (!text && images.length === 0) {
      return {
        action: "deliver",
        reason: "empty",
        decision: null,
        pendingReview: false,
        author: null,
        assetIds: [],
      };
    }

    const deadlineAt = Date.now() + timeoutMs;
    const signal = AbortSignal.timeout(timeoutMs);
    // The SDK's own deadline ends its retries in time; the signal also ends image downloads.
    const requestOptions = { signal, deadlineMs: timeoutMs };
    const context = this.#memory.context(message.conversationId);
    const externalId = `${this.#prefix}${message.id}`;
    const common = {
      authorId: message.authorId,
      ...(context.length > 0 && { context: { items: context.map((assetId) => ({ assetId })) } }),
      ...(message.url && { externalUrl: message.url }),
      ...(this.#settings.uploaderId && { uploaderId: this.#settings.uploaderId }),
    };

    let asset: Asset;
    let memoryAssetId: string | undefined;
    try {
      if (images.length === 0) {
        asset = await this.#submit(externalId, requestOptions, () =>
          this.#client.text.classify(
            {
              ...common,
              text,
              externalId,
              ...(message.edited && { overwrite: true }),
              // Later messages read this one as context, which needs its text kept.
              ...(this.#settings.contextMessages > 0 && {
                processingOptions: { retainContent: true },
              }),
            },
            requestOptions,
          ),
        );
        memoryAssetId = asset.id;
      } else {
        ({ asset, memoryAssetId } = await this.#moderateBundle(
          message,
          text,
          images,
          common,
          externalId,
          deadlineAt,
          signal,
        ));
      }
    } catch (error) {
      return this.#failure(error);
    }

    const assetIds = [asset.id];
    const decision = asset.classification.moderation.decision;
    const pendingReview = asset.classification.moderation.pendingReview !== null;
    const authorStatus = asset.author;
    const author =
      authorStatus && authorStatus.status !== "active"
        ? { status: authorStatus.status, statusUntil: authorStatus.statusUntil }
        : null;
    const base = { decision, pendingReview, author, assetIds };

    if (author && (author.status === "suspended" || author.status === "banned")) {
      return { ...base, action: "remove", reason: "author" };
    }
    if (decision === null) {
      // Still being classified after the wait, or failed: the failure mode decides.
      return { ...base, ...this.#failureAction() };
    }
    if (this.removes(decision)) {
      return { ...base, action: "remove", reason: "decision" };
    }
    if (memoryAssetId) this.#memory.remember(message.conversationId, memoryAssetId);
    return { ...base, action: "deliver", reason: "decision" };
  }

  /** Forgets a conversation's messages, such as when its channel is deleted. */
  forget(conversationId: string): void {
    this.#memory.forget(conversationId);
  }

  /** Whether a decision removes a message. One this version doesn't know does. */
  removes(decision: string): boolean {
    return (
      (this.#settings.removeDecisions as ReadonlySet<string>).has(decision) ||
      !(DECISIONS as readonly string[]).includes(decision)
    );
  }

  /**
   * Moderates a message with images (with or without text) as one CalmLens bundle, so all sub-assets
   * are checked together and decided as one unit.
   */
  async #moderateBundle(
    message: ChatMessage,
    text: string,
    images: readonly ChatImage[],
    common: {
      authorId: string;
      context?: { items: { assetId: string }[] };
      externalUrl?: string;
      uploaderId?: string;
    },
    externalId: string,
    deadlineAt: number,
    signal: AbortSignal,
  ): Promise<{ asset: Asset; memoryAssetId?: string }> {
    const remaining = () => Math.max(1, deadlineAt - Date.now());

    // Resolve private download headers before opening a bundle. Abort sibling fetches
    // on failure and release unread bodies on duplicate delivery.
    const downloads = new AbortController();
    const downloadSignal = AbortSignal.any([signal, downloads.signal]);
    const requestOptions = () => ({ signal: downloadSignal, deadlineMs: remaining() });
    const streams = new Set<ReadableStream<Uint8Array>>();
    try {
      const prepare = async (image: ChatImage) => {
        const name = image.name;
        if (image.url !== undefined && !image.load) return { name, source: { url: image.url } };
        const content = await loadContent(image, downloadSignal);
        if (content.data) {
          if (downloadSignal.aborted) await content.data.cancel();
          else streams.add(content.data);
        }
        downloadSignal.throwIfAborted();
        return { name, source: { content } };
      };
      const batchSize = 2;
      const prepareBatch = (offset: number) =>
        Promise.all(images.slice(offset, offset + batchSize).map(prepare));
      const first = await prepareBatch(0);

      let bundle: Asset;
      let duplicate = false;
      try {
        bundle = await this.#client.assets.create(
          {
            ...common,
            name: externalId,
            type: "bundle",
            // Bundles don't accept overwrite; edits create a fresh bundle instead of reusing the
            // pre-edit external ID.
            ...(!message.edited && { externalId }),
          },
          requestOptions(),
        );
      } catch (error) {
        if (!isCode(error, "asset/duplicate-external-id")) throw error;
        bundle = await this.#client.assets.retrieveByExternalId({ externalId }, requestOptions());
        duplicate = true;
      }

      const author = bundle.author;
      let textSubAssetId: string | undefined;

      if (!duplicate) {
        const upload = async ({ name, source }: (typeof first)[number]) => {
          const fields = { name, parentId: bundle.id, authorId: message.authorId };
          const content = source.content;
          if (!content?.data || !needsParts(content.sizeInBytes)) {
            await this.#client.assets.create({ ...fields, ...source }, requestOptions());
            return;
          }
          if (!this.#client.assets.uploadPart) throw new Error("Multipart upload unavailable");
          let asset: Asset | undefined;
          for await (const part of imageParts(content.data, content.sizeInBytes)) {
            asset = asset
              ? await this.#client.assets.uploadPart({ assetId: asset.id, part }, requestOptions())
              : await this.#client.assets.create(
                  {
                    ...fields,
                    totalSizeInBytes: content.sizeInBytes,
                    part: { ...part, type: content.type },
                  },
                  requestOptions(),
                );
          }
        };
        const uploadImages = async () => {
          for (let i = 0; i < images.length; i += batchSize) {
            const batch = i === 0 ? first : await prepareBatch(i);
            await Promise.all(batch.map(upload));
          }
        };
        const [textSubAsset] = await Promise.all([
          text
            ? this.#client.assets.create(
                {
                  name: "text",
                  parentId: bundle.id,
                  authorId: message.authorId,
                  content: { plainText: text, type: "text/plain" },
                  // Later messages read this sub-asset as context, which needs its text kept.
                  ...(this.#settings.contextMessages > 0 && {
                    processingOptions: { retainContent: true },
                  }),
                },
                requestOptions(),
              )
            : Promise.resolve(undefined),
          uploadImages(),
        ]);
        textSubAssetId = textSubAsset?.id;
        bundle = await this.#client.assets.completeBundle({ assetId: bundle.id }, requestOptions());
      }

      const settled = isSettled(bundle)
        ? bundle
        : await this.#client.assets.waitForDecision(
            { assetId: bundle.id, timeoutMs: remaining(), signal },
            requestOptions(),
          );

      return {
        // Only the upload response carries the author's status; keep it if waitForDecision omits it.
        asset: settled.author || !author ? settled : { ...settled, author },
        memoryAssetId: textSubAssetId,
      };
    } finally {
      downloads.abort();
      for (const stream of streams) {
        if (!stream.locked) void stream.cancel().catch(() => {});
      }
    }
  }

  /**
   * Uploads one sub-asset. A message checked before, such as one a platform delivers twice, already
   * has its asset: its decision is reused rather than failing on the duplicate external ID.
   */
  async #submit(
    externalId: string,
    requestOptions: { signal: AbortSignal; deadlineMs: number },
    upload: () => Promise<Asset>,
  ): Promise<Asset> {
    try {
      return await upload();
    } catch (error) {
      if (!isCode(error, "asset/duplicate-external-id")) throw error;
      return this.#client.assets.retrieveByExternalId({ externalId }, requestOptions);
    }
  }

  #failureAction(): Pick<Verdict, "action" | "reason"> {
    return {
      action: this.#settings.failureMode === "closed" ? "remove" : "deliver",
      reason: "failure",
    };
  }

  #failure(error: unknown): Verdict {
    return {
      ...this.#failureAction(),
      decision: null,
      pendingReview: false,
      author: null,
      assetIds: [],
      error,
    };
  }
}

const loadContent = async (image: ChatImage, signal: AbortSignal) => {
  if (!image.load) throw new Error("An image needs a url or a load function.");
  const { data, type, sizeInBytes } = await image.load(signal);
  return data instanceof Uint8Array
    ? { uint8Array: data, type }
    : { data, type, sizeInBytes: sizeInBytes ?? image.sizeInBytes };
};
