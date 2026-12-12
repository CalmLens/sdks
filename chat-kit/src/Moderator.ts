import type { Asset, CalmLensServerClient } from "calmlens/server";
import { ConversationMemory } from "./ConversationMemory.ts";
import { DECISIONS, type Decision, type ModerationSettings } from "./Settings.ts";

/**
 * The parts of `CalmLensServerClient` the moderator uses, so a test can pass the SDK's mock
 * client and an integration can pass its own copy of the SDK.
 */
export interface ModerationClient {
  text: Pick<CalmLensServerClient["text"], "classify">;
  assets: Pick<CalmLensServerClient["assets"], "classify" | "retrieveByExternalId">;
}

/** An image in a chat message: a URL CalmLens can fetch, or a way to read its bytes. */
export interface ChatImage {
  /** Unique within its message, such as an attachment ID. */
  id: string;
  name: string;
  /**
   * A URL CalmLens can fetch without credentials. Leave it unset when the URL carries a secret,
   * such as a bot token, and give `load` instead.
   */
  url?: string;
  /** Reads the image, for one CalmLens can't fetch itself. */
  load?: (signal: AbortSignal) => Promise<{ data: Uint8Array; type: string }>;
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
   * The strictest decision of the message's parts, or `null` when a part has none. A decision
   * newer than this package is passed through, and removes the message.
   */
  decision: Decision | (string & {}) | null;
  /** Whether CalmLens is waiting for a reviewer on any part. */
  pendingReview: boolean;
  /** The author's CalmLens status, when it isn't `active`. */
  author: { status: "watched" | "suspended" | "banned"; statusUntil: number | null } | null;
  /** The CalmLens asset IDs of the message's parts, in the portal and review queue. */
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

const strictness = (decision: string | null): number => {
  if (decision === null) return -1;
  const index = DECISIONS.indexOf(decision as Decision);
  // A decision this version doesn't know is treated as the strictest.
  return index === -1 ? DECISIONS.length : index;
};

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

    const signal = AbortSignal.timeout(timeoutMs);
    // The SDK's own deadline ends its retries in time; the signal also ends image downloads.
    const requestOptions = { signal, deadlineMs: timeoutMs };
    const context = this.#memory.context(message.conversationId);
    const common = {
      authorId: message.authorId,
      ...(context.length > 0 && { context: { items: context.map((assetId) => ({ assetId })) } }),
      ...(message.url && { externalUrl: message.url }),
      ...(message.edited && { overwrite: true }),
      ...(this.#settings.uploaderId && { uploaderId: this.#settings.uploaderId }),
    };
    const textExternalId = `${this.#prefix}${message.id}`;

    let assets: Asset[];
    try {
      assets = await Promise.all([
        ...(text
          ? [
              this.#submit(textExternalId, requestOptions, () =>
                this.#client.text.classify(
                  {
                    ...common,
                    text,
                    externalId: textExternalId,
                    // Later messages read this one as context, which needs its text kept.
                    ...(this.#settings.contextMessages > 0 && {
                      processingOptions: { retainContent: true },
                    }),
                  },
                  requestOptions,
                ),
              ),
            ]
          : []),
        ...images.map((image) => {
          const externalId = `${this.#prefix}${message.id}:${image.id}`;
          return this.#submit(externalId, requestOptions, async () => {
            const source =
              image.url !== undefined && image.load === undefined
                ? { url: image.url }
                : { content: await loadContent(image, signal) };
            return this.#client.assets.classify(
              { ...common, ...source, name: image.name, externalId },
              requestOptions,
            );
          });
        }),
      ]);
    } catch (error) {
      return this.#failure(error);
    }

    const assetIds = assets.map((asset) => asset.id);
    const decision = assets
      .map((asset) => asset.classification.moderation.decision)
      .reduce((strictest, next) => (strictness(next) > strictness(strictest) ? next : strictest));
    const strictestDecision = assets.some(
      (asset) => asset.classification.moderation.decision === null,
    )
      ? null
      : decision;
    const pendingReview = assets.some(
      (asset) => asset.classification.moderation.pendingReview !== null,
    );
    const authorStatus = assets.find((asset) => asset.author)?.author;
    const author =
      authorStatus && authorStatus.status !== "active"
        ? { status: authorStatus.status, statusUntil: authorStatus.statusUntil }
        : null;
    const base = { decision: strictestDecision, pendingReview, author, assetIds };

    if (author && (author.status === "suspended" || author.status === "banned")) {
      return { ...base, action: "remove", reason: "author" };
    }
    if (strictestDecision === null) {
      // Still being classified after the wait, such as a large image: the failure mode decides.
      return { ...base, ...this.#failureAction() };
    }
    if (this.#removes(strictestDecision)) {
      return { ...base, action: "remove", reason: "decision" };
    }
    const textAsset = text ? assets[0] : undefined;
    if (textAsset) this.#memory.remember(message.conversationId, textAsset.id);
    return { ...base, action: "deliver", reason: "decision" };
  }

  /** Forgets a conversation's messages, such as when its channel is deleted. */
  forget(conversationId: string): void {
    this.#memory.forget(conversationId);
  }

  #removes(decision: string): boolean {
    // A decision this version doesn't know is treated as not allowed.
    return (
      (this.#settings.removeDecisions as ReadonlySet<string>).has(decision) ||
      !(DECISIONS as readonly string[]).includes(decision)
    );
  }

  /**
   * Uploads one part. A message checked before, such as one a platform delivers twice, already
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
  const { data, type } = await image.load(signal);
  return { uint8Array: data, type };
};
