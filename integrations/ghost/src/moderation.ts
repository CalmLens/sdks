import type { Asset } from "calmlens";
import { CalmLensError, type CalmLensServerClient } from "calmlens/server";
import { type PostPart, postParts } from "./content.js";
import { type Outcome, outcomeOf } from "./decisions.js";
import type { GhostAdminClient, GhostPost, GhostResource } from "./ghostAdmin.js";

export interface ModerationOptions {
  /** Whether age-restricted content is published. Default `hold`: Ghost has no age check. */
  ageRestricted: "show" | "hold";
  /** What happens when CalmLens can't be reached: `hold` (the default) or `show` unmoderated. */
  onError: "show" | "hold";
  /** Whether the feature image and images in the body are moderated too. Default true. */
  images: boolean;
  /**
   * The internal tag a held post gets, so editors can find held posts, and which marks the posts
   * the integration may publish again once CalmLens allows them. Default `#calmlens-held`.
   */
  heldTag: string;
}

export const defaultModerationOptions: ModerationOptions = {
  ageRestricted: "hold",
  onError: "hold",
  images: true,
  heldTag: "#calmlens-held",
};

export interface Logger {
  info(message: string): void;
  error(message: string): void;
}

const PREFIX = "ghost";

/** The external ID of one part of a post: `ghost/<posts|pages>/<id>/<fingerprint>`. */
export const externalIdFor = (
  resource: GhostResource,
  postId: string,
  part: Pick<PostPart, "fingerprint">,
) => [PREFIX, resource, postId, part.fingerprint].join("/");

export const parseExternalId = (externalId: string | null | undefined) => {
  const parts = externalId?.split("/");
  if (parts?.length !== 4 || parts[0] !== PREFIX) return null;
  const [, resource, postId, fingerprint] = parts as [string, string, string, string];
  if ((resource !== "posts" && resource !== "pages") || !postId || !fingerprint) return null;
  return { resource: resource as GhostResource, postId, fingerprint };
};

export type ModerationResult = "held" | "released" | "none";

/**
 * Moderates Ghost posts and pages once they're published: their text and images. A post with
 * anything CalmLens doesn't allow (or hasn't decided yet) goes back to draft with the held tag.
 * Later decisions publish a held post again once everything in it is allowed, or take down a
 * published post CalmLens blocks.
 */
export class GhostModerator {
  readonly options: ModerationOptions;

  constructor(
    readonly ghost: GhostAdminClient,
    readonly client: CalmLensServerClient,
    options: Partial<ModerationOptions> = {},
    readonly log: Logger = { info: () => {}, error: (message) => console.error(message) },
  ) {
    this.options = { ...defaultModerationOptions, ...options };
  }

  async #existing(externalId: string): Promise<Asset | null> {
    try {
      return await this.client.assets.retrieveByExternalId({ externalId });
    } catch (error) {
      if (CalmLensError.isCalmLensError(error) && error.code === "asset/not-found") return null;
      throw error;
    }
  }

  /** CalmLens's outcome for one part of a post, reusing a decision it already has for it. */
  async moderatePart(resource: GhostResource, post: GhostPost, part: PostPart): Promise<Outcome> {
    const externalId = externalIdFor(resource, post.id, part);
    const name = `${resource === "posts" ? "Post" : "Page"} ${post.title ?? post.id}`.slice(0, 200);
    const metadata = post.url !== undefined ? { "ghost.url": post.url } : undefined;
    try {
      const asset =
        (await this.#existing(externalId)) ??
        (part.kind === "text"
          ? await this.client.text.classify({
              text: part.value,
              name,
              externalId,
              ...(metadata ? { metadata } : {}),
            })
          : await this.client.assets.classify({
              url: part.value,
              name,
              externalId,
              ...(metadata ? { metadata } : {}),
            }));
      return outcomeOf(asset, this.options);
    } catch (error) {
      if (CalmLensError.isCalmLensError(error) && error.code === "asset/duplicate-external-id") {
        const asset = await this.#existing(externalId);
        if (asset) return outcomeOf(asset, this.options);
      }
      this.log.error(
        `calmlens-ghost: couldn't moderate ${resource} ${post.id}: ${(error as Error).message}`,
      );
      return this.options.onError;
    }
  }

  /** Whether CalmLens allows everything in the post. */
  async #allows(resource: GhostResource, post: GhostPost): Promise<boolean> {
    const outcomes = await Promise.all(
      postParts(post, this.options).map((part) => this.moderatePart(resource, post, part)),
    );
    return outcomes.every((outcome) => outcome === "show");
  }

  #isHeld(post: GhostPost) {
    return (post.tags ?? []).some((tag) => tag.name === this.options.heldTag);
  }

  async #hold(resource: GhostResource, post: GhostPost) {
    const tags = this.#isHeld(post)
      ? post.tags
      : [...(post.tags ?? []), { name: this.options.heldTag }];
    await this.ghost.updatePost(resource, post, {
      status: "draft",
      tags: tags?.map(({ id, name }) => (id ? { id, name } : { name })),
    });
    this.log.info(`calmlens-ghost: held ${resource} ${post.id}`);
  }

  /** Moderates a post or page that was just published or edited while published. */
  async moderatePost(resource: GhostResource, postId: string): Promise<ModerationResult> {
    const post = await this.ghost.getPost(resource, postId);
    if (post?.status !== "published") return "none";
    if (await this.#allows(resource, post)) return "none";
    await this.#hold(resource, post);
    return "held";
  }

  /**
   * Applies an asset's current decision to the post it's about, while the post still has the text
   * or image CalmLens decided: a published post CalmLens now blocks is held, and a held post is
   * published again once CalmLens allows everything in it.
   */
  async apply(asset: Asset): Promise<ModerationResult> {
    const ref = parseExternalId(asset.externalId);
    if (!ref) return "none";
    const outcome = outcomeOf(asset, this.options);
    if (outcome === "pending") return "none";
    const post = await this.ghost.getPost(ref.resource, ref.postId);
    if (
      !post ||
      !postParts(post, this.options).some((part) => part.fingerprint === ref.fingerprint)
    )
      return "none";
    if (outcome === "hold" && post.status === "published") {
      await this.#hold(ref.resource, post);
      return "held";
    }
    if (
      outcome === "show" &&
      post.status === "draft" &&
      this.#isHeld(post) &&
      (await this.#allows(ref.resource, post))
    ) {
      await this.ghost.updatePost(ref.resource, post, {
        status: "published",
        tags: (post.tags ?? [])
          .filter((tag) => tag.name !== this.options.heldTag)
          .map(({ id, name }) => (id ? { id, name } : { name })),
      });
      this.log.info(`calmlens-ghost: published ${ref.resource} ${post.id} again`);
      return "released";
    }
    return "none";
  }
}
