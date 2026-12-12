import type { Asset } from "calmlens";
import { CalmLensError, type CalmLensServerClient } from "calmlens/server";
import { type ContentOptions, type EntityPart, entityParts } from "./content.js";
import {
  type ContentfulApi,
  type Entity,
  isPublished,
  type Kind,
  kindOf,
  type Link,
} from "./contentfulApi.js";
import { type Outcome, outcomeOf } from "./decisions.js";

export interface ModerationOptions extends ContentOptions {
  /** Whether age-restricted content is published. Default `hold`: Contentful has no age check. */
  ageRestricted: "show" | "hold";
  /** What happens when CalmLens can't be reached: `hold` (the default) or `show` unmoderated. */
  onError: "show" | "hold";
  /** The private tag held entries and assets get, which marks the ones CalmLens may publish again. */
  heldTag: string;
}

export const defaultModerationOptions: ModerationOptions = {
  ageRestricted: "hold",
  onError: "hold",
  files: true,
  heldTag: "calmlensHeld",
};

export interface Logger {
  info(message: string): void;
  error(message: string): void;
}

const PREFIX = "contentful";

/**
 * The external ID of one part of an entry or asset:
 * `contentful/<space>/<environment>/<entries|assets>/<ID>/<fingerprint>`.
 */
export const externalIdFor = (
  api: Pick<ContentfulApi, "spaceId" | "environmentId">,
  kind: Kind,
  id: string,
  part: Pick<EntityPart, "fingerprint">,
) => [PREFIX, api.spaceId, api.environmentId, kind, id, part.fingerprint].join("/");

export const parseExternalId = (externalId: string | null | undefined) => {
  const parts = externalId?.split("/");
  if (parts?.length !== 6 || parts[0] !== PREFIX) return null;
  const [, spaceId, environmentId, kind, id, fingerprint] = parts as [
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  if (
    (kind !== "entries" && kind !== "assets") ||
    !spaceId ||
    !environmentId ||
    !id ||
    !fingerprint
  )
    return null;
  return { spaceId, environmentId, kind: kind as Kind, id, fingerprint };
};

export type ModerationResult = "held" | "released" | "none";

/**
 * Moderates published Contentful entries and assets: their text in every locale, and assets'
 * images and video. One with anything CalmLens doesn't allow (or hasn't decided yet) is
 * unpublished, its content kept as a draft, and tagged with the private held tag. Later decisions
 * unpublish what CalmLens blocks, or publish a held entry or asset again once CalmLens allows
 * everything in it.
 */
export class ContentfulModerator {
  readonly options: ModerationOptions;
  #tagReady: Promise<void> | null = null;

  constructor(
    readonly contentful: ContentfulApi,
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

  async #moderatePart(kind: Kind, entity: Entity, part: EntityPart): Promise<Outcome> {
    const externalId = externalIdFor(this.contentful, kind, entity.sys.id, part);
    const name = `${kind === "entries" ? "Entry" : "Asset"} ${entity.sys.id}`;
    const metadata = [{ id: "contentful.id", value: entity.sys.id }];
    try {
      const asset =
        (await this.#existing(externalId)) ??
        (part.kind === "text"
          ? await this.client.text.classify({ text: part.value, name, externalId, metadata })
          : await this.client.assets.classify({ url: part.value, name, externalId, metadata }));
      return outcomeOf(asset, this.options);
    } catch (error) {
      if (CalmLensError.isCalmLensError(error) && error.code === "asset/duplicate-external-id") {
        const asset = await this.#existing(externalId);
        if (asset) return outcomeOf(asset, this.options);
      }
      this.log.error(
        `calmlens-contentful: couldn't moderate ${kind} ${entity.sys.id}: ${(error as Error).message}`,
      );
      return this.options.onError;
    }
  }

  async #allows(kind: Kind, entity: Entity) {
    const outcomes = await Promise.all(
      entityParts(entity, this.options).map((part) => this.#moderatePart(kind, entity, part)),
    );
    return outcomes.every((outcome) => outcome === "show");
  }

  #isHeld(entity: Entity) {
    return (entity.metadata?.tags ?? []).some((tag) => tag.sys.id === this.options.heldTag);
  }

  async #hold(kind: Kind, current: Entity) {
    const unpublished = await this.contentful.unpublish(kind, current);
    if (!this.#isHeld(unpublished)) {
      this.#tagReady ??= this.contentful
        .ensureTag(this.options.heldTag, "CalmLens held")
        .catch((error) => {
          this.#tagReady = null;
          throw error;
        });
      await this.#tagReady;
      const tag: Link = { sys: { type: "Link", linkType: "Tag", id: this.options.heldTag } };
      await this.contentful.update(kind, {
        ...unpublished,
        metadata: { ...unpublished.metadata, tags: [...(unpublished.metadata?.tags ?? []), tag] },
      });
    }
    this.log.info(`calmlens-contentful: unpublished ${kind} ${current.sys.id}`);
  }

  /**
   * Moderates an entry or asset that was just published. `published` is the published content
   * Contentful's webhook sent.
   */
  async moderate(published: Entity): Promise<ModerationResult> {
    const kind = kindOf(published);
    if (!kind) return "none";
    if (await this.#allows(kind, published)) return "none";
    const current = await this.contentful.get(kind, published.sys.id);
    if (!current || !isPublished(current)) return "none";
    await this.#hold(kind, current);
    return "held";
  }

  /**
   * Applies an asset's current decision to the entry or asset it's about, while that still has
   * the text or file CalmLens decided: a published one CalmLens now blocks is unpublished, and a
   * held one is published again once CalmLens allows everything in it.
   */
  async apply(asset: Asset): Promise<ModerationResult> {
    const ref = parseExternalId(asset.externalId);
    if (
      !ref ||
      ref.spaceId !== this.contentful.spaceId ||
      ref.environmentId !== this.contentful.environmentId
    )
      return "none";
    const outcome = outcomeOf(asset, this.options);
    if (outcome === "pending") return "none";
    const current = await this.contentful.get(ref.kind, ref.id);
    if (
      !current ||
      !entityParts(current, this.options).some((part) => part.fingerprint === ref.fingerprint)
    )
      return "none";
    if (outcome === "hold" && isPublished(current)) {
      await this.#hold(ref.kind, current);
      return "held";
    }
    if (
      outcome === "show" &&
      !isPublished(current) &&
      this.#isHeld(current) &&
      (await this.#allows(ref.kind, current))
    ) {
      const untagged = await this.contentful.update(ref.kind, {
        ...current,
        metadata: {
          ...current.metadata,
          tags: (current.metadata?.tags ?? []).filter((tag) => tag.sys.id !== this.options.heldTag),
        },
      });
      await this.contentful.publish(ref.kind, untagged);
      this.log.info(`calmlens-contentful: published ${ref.kind} ${ref.id} again`);
      return "released";
    }
    return "none";
  }
}
